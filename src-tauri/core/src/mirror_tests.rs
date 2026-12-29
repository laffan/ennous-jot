use super::*;
use crate::library::{Content, Saved};
use crate::names::Kind;
use serde_json::{json, Map, Value};

struct Two {
    _dir: tempfile::TempDir,
    cloud: Library,
    here: Library,
    copies: PathBuf,
}

fn two() -> Two {
    let d = tempfile::tempdir().unwrap();
    let open = |name: &str| {
        let cache = d.path().join(format!("{name}-cache"));
        fs::create_dir_all(&cache).unwrap();
        Library::open(d.path().join(name), &cache)
    };
    Two { cloud: open("cloud"), here: open("here"), copies: d.path().join("copies.json"), _dir: d }
}

fn doc(lib: &mut Library, text: &str) -> Content {
    lib.create(Kind::Doc, Place::Inbox, "", text).unwrap()
}

fn edit(lib: &mut Library, id: &str, text: &str) {
    let base = lib.read(id).unwrap().hash;
    assert!(matches!(lib.write(id, text, &base).unwrap(), Saved::Saved { .. }));
}

/// (place, text) of everything, in order.
fn all(lib: &mut Library) -> Vec<(Place, String)> {
    let mut out: Vec<_> = lib.list().into_iter().map(|i| (i.place, lib.read(&i.id).unwrap().content)).collect();
    out.sort_by_key(|(p, t)| (p.folder(), t.clone()));
    out
}

fn text(lib: &mut Library, id: &str) -> String {
    lib.read(id).unwrap().content
}

fn whats(p: &Preview) -> Vec<(What, String)> {
    let mut out: Vec<_> = p.changes.iter().map(|c| (c.what, c.item.title.clone())).collect();
    out.sort_by_key(|(_, t)| t.clone());
    out
}

fn patch(v: Value) -> Map<String, Value> {
    v.as_object().unwrap().clone()
}

#[test]
fn turning_icloud_off_starts_with_a_copy() {
    let Two { mut cloud, mut here, copies, _dir } = two();
    let a = doc(&mut cloud, "one").item;
    cloud.create(Kind::Notebook, Place::Archive, "Map", r#"{"shapes":[]}"#).unwrap();
    fs::create_dir_all(cloud.images_dir()).unwrap();
    fs::write(cloud.images_dir().join("cow-1.png"), "x").unwrap();
    store::update(&cloud.meta_dir(), "settings", patch(json!({"fontSize": 20})), 1).unwrap();

    assert_eq!(overwrite(&mut cloud, &mut here, &copies).unwrap(), Moved { items: 2, waiting: 0 });
    let copy = here.list();
    assert_eq!(copy, cloud.list(), "ids, places, titles and times");
    assert!(copy.contains(&a));
    assert!(here.images_dir().join("cow-1.png").exists());
    assert_eq!(Value::Object(store::load(&here.meta_dir(), "settings")), json!({"fontSize": 20}));
    // Doing it again finds nothing to do.
    let p = preview(&mut cloud, &mut here, &copies).unwrap();
    assert_eq!((p.total, p.changes.len(), p.settings), (2, 0, false));
    assert_eq!(overwrite(&mut cloud, &mut here, &copies).unwrap().items, 0);
}

#[test]
fn a_refresh_says_what_it_does_and_does_that() {
    let Two { mut cloud, mut here, copies, _dir } = two();
    let id = |c: Content| c.item.id;
    let newer = id(doc(&mut cloud, "a newer"));
    let both = id(doc(&mut cloud, "b both"));
    let filed = id(doc(&mut cloud, "c filed"));
    let mine = id(doc(&mut cloud, "d mine"));
    doc(&mut cloud, "e same");
    overwrite(&mut cloud, &mut here, &copies).unwrap();

    edit(&mut cloud, &newer, "a newer, there");
    edit(&mut cloud, &both, "b both, there");
    edit(&mut here, &both, "b both, here");
    cloud.place(&filed, Place::Archive).unwrap();
    edit(&mut here, &mine, "d mine, here");
    doc(&mut cloud, "f new");
    doc(&mut here, "g only here");
    store::update(&cloud.meta_dir(), "styles", patch(json!({"s": {}})), 1).unwrap();

    let before = all(&mut here);
    let p = preview(&mut cloud, &mut here, &copies).unwrap();
    assert_eq!(all(&mut here), before, "looking changes nothing");
    assert_eq!((p.total, p.settings), (6, true));
    use What::*;
    let t = String::from;
    assert_eq!(
        whats(&p),
        [(Newer, t("a newer, there")), (Replaces, t("b both, there")), (Moves, t("c filed")), (Replaces, t("d mine")), (New, t("f new")), (Here, t("g only here"))]
    );

    overwrite(&mut cloud, &mut here, &copies).unwrap();
    let trash = [(Place::Trash, t("b both, here")), (Place::Trash, t("d mine, here")), (Place::Trash, t("g only here"))];
    let want: Vec<_> = all(&mut cloud).into_iter().chain(trash).collect();
    assert_eq!(all(&mut here), want);
    assert_eq!(preview(&mut cloud, &mut here, &copies).unwrap().changes.len(), 0);
}

#[test]
fn turning_icloud_on_again_brings_each_sides_changes() {
    let Two { mut cloud, mut here, copies, _dir } = two();
    let id = |c: Content| c.item.id;
    let there = id(doc(&mut cloud, "a there"));
    let mine = id(doc(&mut cloud, "b mine"));
    let both = id(doc(&mut cloud, "c both"));
    let filed = id(doc(&mut cloud, "d filed"));
    let apart = id(doc(&mut cloud, "e apart"));
    let gone = id(doc(&mut cloud, "f gone here"));
    overwrite(&mut cloud, &mut here, &copies).unwrap();

    edit(&mut cloud, &there, "a there 2");
    edit(&mut here, &mine, "b mine 2");
    let at = here.read(&mine).unwrap().item.modified;
    edit(&mut cloud, &both, "c both there");
    edit(&mut here, &both, "c both here");
    here.place(&filed, Place::Archive).unwrap();
    // Filed on one side and written in on the other.
    here.place(&apart, Place::Pinned).unwrap();
    edit(&mut cloud, &apart, "e apart 2");
    here.place(&gone, Place::Trash).unwrap();
    here.delete(&gone).unwrap();
    doc(&mut here, "g new");
    store::update(&here.meta_dir(), "settings", patch(json!({"x": 1})), 5).unwrap();
    store::update(&cloud.meta_dir(), "settings", patch(json!({"x": 2, "y": 3})), 4).unwrap();

    give_back(&mut cloud, &mut here, &copies);
    let t = String::from;
    assert_eq!(
        all(&mut cloud),
        [
            (Place::Archive, t("d filed")),
            (Place::Inbox, t("a there 2")),
            (Place::Inbox, t("b mine 2")),
            (Place::Inbox, t("c both here")),
            (Place::Inbox, t("c both there")),
            (Place::Inbox, t("f gone here")),
            (Place::Inbox, t("g new")),
            (Place::Pinned, t("e apart 2")),
        ]
    );
    assert_eq!(text(&mut cloud, &both), "c both there", "the item is the one that was there; ours is beside it");
    assert_eq!(cloud.read(&mine).unwrap().item.modified, at);
    assert_eq!(Value::Object(store::load(&cloud.meta_dir(), "settings")), json!({"x": 1, "y": 3}));
    assert!(here.list().is_empty() && !copies.exists() && !here.meta_dir().join("settings.json").exists());
    // And nothing the second time.
    let after = all(&mut cloud);
    assert_eq!(give_back(&mut cloud, &mut here, &copies), 0);
    assert_eq!(all(&mut cloud), after);
}

#[test]
fn what_was_written_without_icloud_moves_into_it() {
    let Two { mut cloud, mut here, copies, _dir } = two();
    doc(&mut here, "one");
    fs::create_dir_all(here.images_dir()).unwrap();
    fs::write(here.images_dir().join("cow-1.png"), "x").unwrap();
    doc(&mut cloud, "two");
    assert_eq!(give_back(&mut cloud, &mut here, &copies), 1);
    assert_eq!((cloud.list().len(), here.list().len()), (2, 0));
    assert!(cloud.images_dir().join("cow-1.png").exists() && !here.images_dir().join("cow-1.png").exists());
}

/// iCloud's own mark for a file it has only listed.
fn send_away(lib: &mut Library, id: &str) {
    let (_, path) = lib.file(id).unwrap();
    let name = path.file_name().unwrap().to_string_lossy().into_owned();
    fs::write(path.with_file_name(format!(".{name}.icloud")), "").unwrap();
    fs::remove_file(path).unwrap();
}

#[test]
fn what_icloud_has_yet_to_deliver_is_left_alone() {
    let Two { mut cloud, mut here, copies, _dir } = two();
    let a = doc(&mut cloud, "a").item.id;
    let b = doc(&mut cloud, "b").item.id;
    overwrite(&mut cloud, &mut here, &copies).unwrap();
    edit(&mut here, &a, "a, here");
    send_away(&mut cloud, &a);
    assert_eq!(not_here(&cloud).len(), 1);

    let p = preview(&mut cloud, &mut here, &copies).unwrap();
    assert_eq!(whats(&p), [(What::Waiting, "a".to_string())]);
    assert_eq!(whats(&preview_fetch(&mut cloud)), [(What::New, "a".to_string())]);
    assert_eq!(overwrite(&mut cloud, &mut here, &copies).unwrap(), Moved { items: 0, waiting: 1 });
    assert_eq!(text(&mut here, &a), "a, here");

    // Changed here, and what it changed from can't be seen: it waits, with
    // the note of what was copied, and the other one doesn't.
    give_back(&mut cloud, &mut here, &copies);
    assert_eq!(here.list().iter().map(|i| i.id.as_str()).collect::<Vec<_>>(), [a.as_str()]);
    assert!(copies.exists() && cloud.read(&b).is_ok());
}

#[test]
fn an_empty_icloud_overwrites_nothing() {
    let Two { mut cloud, mut here, copies, _dir } = two();
    assert!(overwrite(&mut cloud, &mut here, &copies).is_ok());
    doc(&mut here, "one");
    assert!(overwrite(&mut cloud, &mut here, &copies).is_err());
    assert_eq!(all(&mut here), [(Place::Inbox, "one".to_string())]);
}

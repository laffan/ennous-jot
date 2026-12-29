use super::*;

fn fresh() -> (tempfile::TempDir, Library) {
    let d = tempfile::tempdir().unwrap();
    let cache = d.path().join("cache");
    fs::create_dir_all(&cache).unwrap();
    let lib = Library::open(d.path().join("root"), &cache);
    (d, lib)
}

fn doc(lib: &mut Library, text: &str) -> Content {
    lib.create(Kind::Doc, Place::Inbox, "", text).unwrap()
}

#[test]
fn a_doc_is_a_markdown_file_named_after_its_first_line() {
    let (_d, mut lib) = fresh();
    let c = doc(&mut lib, "# Milk\neggs");
    assert_eq!((c.item.title.as_str(), c.item.excerpt.as_str()), ("Milk", "eggs"));
    let path = lib.root().join("Inbox").join(format!("Milk ~{}.md", c.item.id));
    assert_eq!(fs::read_to_string(path).unwrap(), "# Milk\neggs");
}

#[test]
fn a_save_from_an_old_text_is_refused_with_the_new_one() {
    let (_d, mut lib) = fresh();
    let c = doc(&mut lib, "one");
    let id = c.item.id.clone();
    let Saved::Saved { hash, .. } = lib.write(&id, "one two", &c.hash).unwrap() else { panic!() };
    // Another device's save, from the same start.
    match lib.write(&id, "one three", &c.hash).unwrap() {
        Saved::Changed { content, hash: now, .. } => assert_eq!((content.as_str(), now), ("one two", hash)),
        other => panic!("{other:?}"),
    }
    // Saving what is already there is not a conflict.
    assert!(matches!(lib.write(&id, "one two", "stale").unwrap(), Saved::Saved { .. }));
}

#[test]
fn text_from_outside_is_a_doc_and_no_text_is_none() {
    let (_d, mut lib) = fresh();
    let item = lib.take_text("Call the plumber\r\nabout\rthe sink").unwrap();
    assert_eq!((item.kind, item.place, item.title.as_str()), (Kind::Doc, Place::Inbox, "Call the plumber"));
    assert_eq!(lib.read(&item.id).unwrap().content, "Call the plumber\nabout\nthe sink");
    assert!(lib.take_text(" \r\n").is_err());
    assert_eq!(lib.list().len(), 1);
}

#[test]
fn moving_keeps_the_time_and_the_id() {
    let (_d, mut lib) = fresh();
    let c = doc(&mut lib, "one");
    for place in [Place::Pinned, Place::Archive, Place::Trash, Place::Inbox] {
        let moved = lib.place(&c.item.id, place).unwrap();
        assert_eq!((moved.place, moved.modified), (place, c.item.modified));
    }
}

#[test]
fn the_file_takes_the_items_name_when_it_is_put_down() {
    let (_d, mut lib) = fresh();
    let c = doc(&mut lib, "s");
    lib.write(&c.item.id, "Shopping\nmilk", &c.hash).unwrap();
    lib.rename(&c.item.id, None).unwrap();
    assert!(lib.root().join("Inbox").join(format!("Shopping ~{}.md", c.item.id)).exists());
    assert_eq!(lib.list().len(), 1);
}

#[test]
fn only_trash_is_deleted() {
    let (_d, mut lib) = fresh();
    let a = doc(&mut lib, "a").item.id;
    let b = doc(&mut lib, "b").item.id;
    assert!(lib.delete(&a).is_err());
    lib.place(&a, Place::Trash).unwrap();
    assert_eq!(lib.empty_trash().unwrap(), 1);
    assert_eq!(lib.list().iter().map(|i| i.id.clone()).collect::<Vec<_>>(), [b]);
}

#[test]
fn notebooks_round_trip_and_keep_their_name() {
    let (_d, mut lib) = fresh();
    let body = r#"{"format":"ennousnote","version":1,"shapes":[{"id":"a","type":"text","text":"hello"}]}"#;
    let c = lib.create(Kind::Notebook, Place::Inbox, "29 December", body).unwrap();
    assert_eq!((c.item.title.as_str(), c.item.excerpt.as_str(), c.content.as_str()), ("29 December", "hello", body));
    let renamed = lib.rename(&c.item.id, Some("Plan")).unwrap();
    assert_eq!((renamed.title.as_str(), renamed.id), ("Plan", c.item.id));
}

#[test]
fn files_dropped_in_by_hand_are_items() {
    let (_d, mut lib) = fresh();
    fs::write(lib.root().join("Inbox/From a friend.md"), "Hi\nthere").unwrap();
    fs::write(lib.root().join("Inbox/photo.png"), "no").unwrap();
    let items = lib.list();
    assert_eq!(items.len(), 1);
    let moved = lib.place(&items[0].id, Place::Archive).unwrap();
    assert_eq!(moved.id, items[0].id);
    assert!(lib.root().join("Archive").join(format!("From a friend ~{}.md", moved.id)).exists());
}

#[test]
fn an_item_icloud_has_only_listed_is_shown_and_not_read() {
    let (_d, mut lib) = fresh();
    fs::write(lib.root().join("Inbox/.Far away ~abcd2345.md.icloud"), "").unwrap();
    let items = lib.list();
    assert_eq!((items[0].id.as_str(), items[0].title.as_str(), items[0].here), ("abcd2345", "Far away", false));
    assert!(lib.read("abcd2345").is_err());
    lib.place("abcd2345", Place::Archive).unwrap();
    assert!(lib.root().join("Archive/.Far away ~abcd2345.md.icloud").exists());
}

#[test]
fn one_item_in_two_folders_is_one_item() {
    let (_d, mut lib) = fresh();
    let c = doc(&mut lib, "one");
    let name = format!("one ~{}.md", c.item.id);
    let other = lib.root().join("Archive").join(&name);
    fs::write(&other, "one more").unwrap();
    let later = SystemTime::now() + Duration::from_secs(5);
    fs::File::options().write(true).open(&other).unwrap().set_modified(later).unwrap();
    let items = lib.list();
    assert_eq!((items.len(), items[0].place), (1, Place::Archive));
}

#[test]
fn a_losing_version_becomes_an_item_once() {
    let (d, mut lib) = fresh();
    let c = doc(&mut lib, "mine");
    let version = d.path().join("version");
    fs::write(&version, "theirs").unwrap();
    let e = lib.find(&c.item.id).unwrap();
    assert_eq!(keep_version(&e, &version), Some(true));
    assert_eq!(keep_version(&e, &version), Some(true));
    let mut items = lib.list();
    items.sort_by_key(|i| i.title.clone());
    assert_eq!(items.iter().map(|i| i.title.as_str()).collect::<Vec<_>>(), ["mine", "theirs"]);
}

#[test]
fn search_reads_past_the_title_and_says_where() {
    let (_d, mut lib) = fresh();
    let a = doc(&mut lib, "Shopping\n\nmilk, EGGS and bread").item.id;
    doc(&mut lib, "Something else");
    let n = lib.create(Kind::Notebook, Place::Archive, "Map", r##"{"shapes":[{"type":"text","text":"# Farm\neggs here"}]}"##).unwrap().item.id;
    let found = |q: &str| {
        let mut all: Vec<_> = lib.search(q).into_iter().map(|f| (f.id, f.line)).collect();
        all.sort();
        all
    };
    let one = |id: &str, line: &str| (id.to_string(), line.to_string());
    let mut want = vec![one(&a, "milk, EGGS and bread"), one(&n, "eggs here")];
    want.sort();
    assert_eq!(found("eggs"), want);
    assert_eq!(found("bread milk"), [one(&a, "milk, EGGS and bread")]);
    assert_eq!(found("shopping"), [one(&a, "")]);
    assert_eq!(found("map"), [one(&n, "")]);
    assert!(found("  ").is_empty());
}

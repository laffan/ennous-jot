# Ennous Jot

A place to write something down before you know where it belongs. A list on the left, a page on the right. It opens on an empty doc, keeps what you type, and keeps nothing if you type nothing. For iPhone, iPad and Mac, in step over iCloud.

Items are Ennous's own: docs are Markdown, notebooks are `.ennousnote`, styles are Ennous styles. When you know where one belongs, **Send to Ennous** puts it in a desk.

## What is in it

- **The list:** Inbox, with pinned items on top; Archive; Trash. Swipe a row to the left for Archive and Trash, or all the way to archive it, and to the right to pin it, with a finger or on a trackpad; hold it, or right-click, for the rest. Search looks in the text as well: each row shows the line that matched, and the item opens at it with the matches lit. Pressing the open row goes on to the next one.
- **Docs:** Ennous's editor with its shortcuts, focus mode, Zen Focus, Campfire Cursor, typewriter scrolling, Ratchet and private mode. Their options are in Settings → Editor. ⌘ tapped three times lights the campfire and puts it out.
- **Notebooks:** Ennous's canvas and toolbar with one brush and one highlighter, and without split, grab, bookmarks and layers. **Share…** in the palette (**Export…** on a Mac) makes a PNG, JPG, PDF or `.ennousnote` of what is selected, what is on screen, or everything.
- **Styles:** choose, import, duplicate; edit text, headings and caret. The page shows a style while the pointer is on it, in the palette and in Settings. Whatever else a style has (background, effects) is drawn, and is edited in Ennous.
- **No status bar** on an iPhone or iPad. A pointer at the top of the window brings it back. A window that doesn't fill the iPad's screen keeps its own, with the buttons that close and resize it.
- **The palette** (⌘P, or the middle button on a phone) has every command, and finds items.

| | |
|---|---|
| New doc, new notebook | ⌘N, ⌃N |
| Palette | ⌘P |
| Show or hide the list | ⌘\ |
| Search everything | ⇧⌘F |
| Archive | ⌘E |
| Send to Ennous | ⇧⌘E |
| Bring Jot to the front from any app (Mac) | ⌃⇧J |

All of them can be changed in Settings → Shortcuts.

## Text from elsewhere

On an iPhone or iPad (iOS 17), the Shortcuts app has two actions of Jot's. Both are also there without making a shortcut: in Spotlight, on the Action button, and by voice ("New doc in Jot").

| Action | |
|---|---|
| **New Doc** | Makes a doc in the Inbox from the text it is given, and gives a link to it. With **Open When Run** off, Jot stays closed and the shortcut goes on |
| **New Doc from Clipboard** | Opens Jot at a new doc with what is on the clipboard |

From iOS 18 there are two buttons for Control Center, the Lock Screen and the Action button: **New Doc** and **New Doc from Clipboard**. In Control Center: hold an empty spot, Add a Control, Jot.

iOS shows the clipboard only to an app that is on screen, and asks first when another app put the text there. After the first time, Settings → Apps → Jot → Paste from Other Apps → Allow stops it asking. A shortcut can do without: Get Clipboard, then New Doc with Open When Run off, keeps the clipboard and leaves you where you were, and a shortcut can be a button in Control Center too.

Links do the same for any app, on a Mac as well (in Shortcuts there, with Open URLs):

| Link | |
|---|---|
| `ennousjot://new?text=Some%20text` | A doc with the text, or a blank one without |
| `ennousjot://clipboard` | A doc of what is on the clipboard |
| `ennousjot://open?id=k3f9a2bc` | An item. This is the link **New Doc** gives |
| `ennousjot://notebook` | A notebook |

## Running it

You need Node 22+, Rust, and for the iPhone and iPad a Mac with Xcode, XcodeGen and CocoaPods (what Ennous needs).

```bash
npm install
npm run tauri dev      # on a Mac
```

`npm run dev` alone runs the page in a browser at `localhost:5183`, with a library in the browser's storage and pretend desks to send to. It is enough to try everything but iCloud, and that can be pretended: `localStorage["jot.cloud"] = localStorage["jot.library"]`, and reload. `npm run dev -- --host` prints an address to open in Safari on an iPhone or iPad on the same network.

### Once, for iCloud

At [developer.apple.com/account](https://developer.apple.com/account), Certificates, Identifiers & Profiles, or by letting Xcode do it in the steps below:

1. Register the iCloud container `iCloud.io.natelaffan.ennousjot`. A container can't be renamed or deleted afterwards.
2. Register the App ID `io.natelaffan.ennousjot` with **iCloud** (Include CloudKit support), and select **two** containers: that one, and Ennous's `iCloud.io.natelaffan.ennouswriter`.

Ennous has to be a build with iCloud as well (`npm run ios:add-icloud` there), from the branch that has `src-tauri/src/handoff.rs`.

### iPhone and iPad

```bash
export APPLE_DEVELOPMENT_TEAM=ABCDE12345   # your team's id
npm run ios:init       # makes src-tauri/gen/apple, with iCloud, the icon and the privacy manifest
npm run ios:open       # once: under Signing & Capabilities, check the team of both targets and that both containers are ticked
npm run deploy:ios     # build and install; -- --device "Name", or -- --device all
npm run deploy:iphone  # the same, for the only iPhone, on a cable or Wi-Fi
npm run deploy:ipad    # Ennous's script: build with pnpm, install on the iPad on this Wi-Fi, check it arrived; -- --dry-run
```

The project in `src-tauri/gen/apple` isn't in git. When a pull brings something that belongs in it, the deploy commands say so, and `npm run ios:setup` puts it in and keeps your team.

`npm run tauri ios dev` runs it with live reload. `npm run ios:init -- --no-icloud` makes a project a free Apple ID can sign; items then stay on the device.

### Mac

```bash
JOT_SIGN_IDENTITY="Apple Development: …" \
JOT_PROVISION_PROFILE=~/Downloads/Jot_Mac.provisionprofile \
npm run build:macos
```

The profile is a macOS App Development one for the App ID above, with this Mac in it. Without the two variables you get a build that isn't signed for iCloud. That build, and `tauri dev`, still use Jot's iCloud folder if a signed build has made it, on this Mac or on a phone; macOS may ask whether to allow it. If there is no such folder the library is in `~/Library/Application Support/io.natelaffan.ennousjot/Library`, and moves into iCloud the first time there is one.

## How it works

**The library is folders of files.** There is no index.

```text
iCloud Drive/Ennous Jot/
  Inbox/    Shopping list ~k3f9a2bc.md
  Pinned/   Archive/   Trash/
  Images/   cow-1f2e3d4c.png
  .jot/     settings.json  styles.json
```

The folder is the item's state and the eight characters after `~` are its identity, so iCloud can deliver files in any order and nothing has to agree with anything else. Archiving is a move. A file takes its doc's first line as its name when you leave the doc.

**Saving names what it started from.** If the file has changed underneath, nothing is overwritten: the two edits are merged where they don't touch, and where they do the other version is kept as an item of its own and Jot says so. iCloud's own conflict versions come in the same way.

**iCloud can be turned off**, for one device, in Settings → General. The library is then a folder in the app's own storage that starts as a copy of the one in iCloud. **Refresh from iCloud** makes it one again: it lists what would come, asks, and puts what it replaces in the Trash. Turning iCloud on adds what was written meanwhile. What was copied is noted, so an item changed on one side only is that side's, and one changed on both is kept twice (`core/src/mirror.rs`). With iCloud on there is no second copy to replace, and a refresh fetches what is missing or old.

"On" in Settings means that the system gave Jot its folder. Whether what is in it has reached iCloud is asked of each file, and said beside it.

**Settings sync key by key**, each with the time it was changed. What belongs to a device (text size, column width, whether the list is open) stays on it.

**Most of it is Ennous's code, unedited.** `carry.json` names the files that are copied from Ennous, byte for byte and at the same paths. `npm run carry` copies them again from `../ennous`, `npm run carry:check` says if one was edited here. Change those in Ennous. Everything else under `src/` is Jot's, `src/app/` most of all.

| | |
|---|---|
| `src/app/` | The app: list, session, palette, settings, phone |
| `src/notebook/notes-canvas.ts`, `ui/toolbar.ts` | The notebook around Ennous's canvas |
| `src-tauri/core/` | The library, iCloud, desks and the mailbox, in plain Rust with tests |
| `src-tauri/src/` | The commands, the window, the summon shortcut |
| `src-tauri/tauri-plugin-jot/` | Swift for iOS: the keyboard, haptics, Pencil double tap, the status bar, news from iCloud |
| `shortcuts/` | Swift for iOS: the actions in Shortcuts, and the extension with the Control Center buttons. `scripts/ios-shortcuts.mjs` adds them to the Xcode project |
| [HANDOFF.md](HANDOFF.md) | How an item gets to a desk |

The interface follows Ennous's style guide (`style-guide/README.md` there).

## Checks

```bash
npm test               # carried files, units, and the app in Chromium
npm run test:rust      # the library, on any system
```

The browser tests need Playwright: `npm i --no-save playwright && npx playwright install chromium`, or `JOT_PLAYWRIGHT_MODULE`.

**Trackpads on an iPad** need the window scene in `src-tauri/Info.ios.plist`: without one, scrolling is sideways in landscape. `npm run deploy:ios` says so if a build has lost it.

**Not verified here.** This was written without a Mac. The Rust type-checks for macOS and iOS and is tested on Linux; the page is tested in Chromium at Mac, iPad and iPhone sizes. The Swift plugin type-checks against stand-ins for UIKit, not the real SDK; nothing has been signed, and two devices have not shared a library over iCloud. Those are the first things to try.

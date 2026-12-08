# AO3 Userscript Bookmark Tools

A userscript for [Archive of Our Own](https://archiveofourown.org) for readers who keep two collections of bookmarks, for example "WIP" for works in progress and "TBR" for completed works to read. It does three things:

- **Add** a work to the right collection in one click, from the work's own page.
- **Move** completed works from one collection to the other in one go, instead of editing their bookmarks one by one.
- Switch several bookmarks to **private or public** at once.

**[Install](https://raw.githubusercontent.com/lostquill/ao3-userscript-bookmark-tools/main/ao3-bookmark-tools.user.js)** (needs [Tampermonkey](https://www.tampermonkey.net/))

## Features

- A button on a work's own page bookmarks it straight into the right collection: completed works go to your target collection, works in progress to the other one
- A button at the top of a collection's bookmarks moves every **completed work** to the target collection at once, and another one sends every work in progress back to the other collection
- A button on each bookmark moves just that one: completed works to the target, works in progress back to the other collection
- Select several bookmarks, or a whole list, and make them private or public in one go
- A bookmark's other collections are never touched
- Goes through the pages of results by itself
- Only edits your own bookmarks
- Keeps your bookmark notes and tags
- Shows the works it found and asks before changing a whole list, with a dry run mode
- Dialogs that follow your AO3 skin, and a settings entry in the navigation bar
- Changes 100 bookmarks per run at most, unless you choose another maximum, and can be stopped at any time
- Stays within AO3's limits: one request at a time, a pause between them, and it stops by itself if AO3 starts refusing

## Install

1. Install [Tampermonkey](https://www.tampermonkey.net/).
2. Click **[Install AO3 Bookmark Tools](https://raw.githubusercontent.com/lostquill/ao3-userscript-bookmark-tools/main/ao3-bookmark-tools.user.js)**, then confirm in the Tampermonkey page that opens.

Tampermonkey then keeps the script up to date by itself.

### On a phone

The script does not need Tampermonkey's own functions, so it should also run in other userscript managers, such as [Userscripts](https://github.com/quoid/userscripts) for Safari on iPhone and iPad: save `ao3-bookmark-tools.user.js` in the folder that app uses, then allow it on `archiveofourown.org`.

There, the settings are kept in the browser's storage for AO3: they are separate from the ones on your computer, so enter them again from the **Userscripts** menu of AO3's navigation bar.

## Settings

Open the settings from the **Userscripts** menu in AO3's navigation bar, then **Bookmark Tools**. The same entry exists in the Tampermonkey menu, as **Bookmark Tools settings…** The settings also open by themselves the first time you click one of the script's buttons.

- **Completed works go to**: your target collection. Type its short name, the part after `/collections/` in its URL
- **Works in progress go to**: an optional second collection. Leave it empty if you only want to add completed works to the target
- the **names shown on the buttons** ("TBR" and "WIP" by default)
- whether the bookmarks the script creates from a work's page are **private** (they are public by default)

The **Userscripts** menu is shared by several AO3 userscripts: if none of yours has created it yet, this script does.

## In a collection's bookmarks

1. Log in to AO3.
2. Open the bookmarks of a collection, for example your "WIP" collection. Any filter you apply is respected. There is no need to filter on completed works: the script adds `complete:true` to the search by itself, so it only reads the pages of completed works.
3. Click **Move completed → TBR** at the top of the list, next to AO3's own buttons. The script first checks the list: if no work is completed, it says so and stops.
4. Otherwise a dialog lists the works it found, with links to them. Nothing has been changed yet. Check the collection they will be added to, then click **Move … bookmarks**. Progress is shown in the button, and a summary appears at the end.

In that dialog you can also:

- change the collection the works are added to. What you type becomes the saved setting
- untick **Remove them from … (this collection)** to only add the works, or tick it on another collection's page to move them out of that one
- change the **maximum for this run** (100 by default, 300 at most). The dialog tells you how long the run will take
- under **More options**, ask for a **dry run**: nothing is modified, and the console (F12) lists what would be done

When the results span several pages, the dialog only lists the first one. The script then reads as many pages as the maximum needs. To stop a run, click its button again.

To move a single work instead, click **Move to TBR** on its bookmark, between **Delete** and **Add To Collection**. You can click several in a row: they are queued.

### One button per bookmark

Each of your bookmarks gets a button when the work is not where it belongs: a completed work belongs in the target collection, a work in progress in the optional one. These buttons also appear on a collection's home page, under **Recent bookmarks**, and on the list of all your bookmarks.

| The work is | You are on the page of | Button | What it does |
| --- | --- | --- | --- |
| Completed | the optional collection | **Move to TBR** | Adds it to the target, removes it from the optional collection |
| Completed | another collection | **Add to TBR** | Adds it to the target |
| Completed | the target | none | |
| In progress | the target | **Move to WIP** | Adds it to the optional collection, removes it from the target |
| In progress | another collection | **Add to WIP** | Adds it to the optional collection |
| In progress | the optional collection | none | |

- **Move** only happens on the page of the collection the work leaves. Everywhere else the work is only added, and nothing is removed.
- On a list that belongs to no collection, such as the list of all your bookmarks, the rule is the one of a work's page, below: **Move** when the bookmark is in the other collection, **Add** otherwise.
- No button when the bookmark is already in the right collection.
- A work in progress gets no button when no optional collection is set.
- Either way, the bookmark's other collections are left alone.

### The button for the whole list

At the top of a collection's bookmarks, the same rule applies to the whole list, with one button for the completed works and one for the works in progress:

| You are on the bookmarks of | Buttons |
| --- | --- |
| the optional collection | **Move completed → TBR** |
| the target | **Move in progress → WIP** |
| another collection | **Add completed → TBR** and **Add in progress → WIP** |

Nothing changes on the click itself: the script first counts the works, then asks you to confirm. Without an optional collection, only **Add completed → TBR** exists.

These whole-list buttons only appear on the bookmarks of a collection, never on the list of all your bookmarks.

## On a work's page

A button appears next to AO3's **Bookmark** button when the work is not where it belongs. One click is enough: there is no confirmation.

| The work is | Your bookmark is in | Button | What it does |
| --- | --- | --- | --- |
| Completed | neither collection, or no bookmark yet | **Add to TBR** | Adds it to the target |
| Completed | the optional collection | **Move to TBR** | Adds it to the target, removes it from the optional collection |
| Completed | the target | none | |
| In progress | neither collection, or no bookmark yet | **Add to WIP** | Adds it to the optional collection |
| In progress | the target | **Move to WIP** | Adds it to the optional collection, removes it from the target |
| In progress | the optional collection | none | |

- If you have no bookmark for the work yet, the script creates one. Otherwise it edits the one you have, and keeps its notes, tags and visibility.
- A work in progress gets no button when no optional collection is set.
- The page reloads after a successful click, so that AO3's own bookmark form is up to date.

## Private or public, several bookmarks at once

On any list of bookmarks where some are yours, including the list of all your bookmarks:

1. Click **Select bookmarks** at the top of the list. A **Select** box appears on each of your bookmarks, and a bar at the bottom of the screen.
2. Tick the bookmarks you want. The bar can also select every bookmark of the page, or the whole list, filters included.
3. Click **Make private** or **Make public**. A dialog lists the bookmarks that will change. Nothing has been changed yet.

Only the private/public setting changes: notes, tags and collections are kept. Bookmarks that are already as you want them are skipped. Click **Stop selecting** or **Cancel** to leave without changing anything.

## Staying within AO3's limits

AO3 limits how many requests an account may send, and blocks for a while those who send too many. The script is built to stay far below that limit:

- It sends one request at a time, never two together, and waits 6 seconds between them. Changing a bookmark takes two requests, so about 12 seconds. Only a single bookmark you click by hand is saved right away; the pause comes before the next one.
- A run changes **100 bookmarks at most** (about 20 minutes). You can type another maximum in the dialog, up to 300. For more, launch it again later.
- It only reads as many pages of the list as that maximum needs, and it asks AO3 for the bookmarks to change only (completed works, public bookmarks…), so few pages are read.
- A bookmark that is already as wanted, as far as the list shows, costs no request.
- If AO3 answers "too many requests", the script waits as long as AO3 asks, then goes on more slowly. At the third such answer in a row, or at the first sign of a refusal (an error page, a security check, being logged out), it **stops by itself** and tells you what was done.
- You can stop a run yourself: click its button again, or **Cancel** in the selection bar. It stops after the bookmark in progress.

A run that stopped, or that reached its maximum, is continued by launching it again: what is done stays done, and the script goes on with the rest.

Keep the tab open until the summary appears. Details are in the browser console (F12).

After a change, AO3 can take a minute or so before a collection's list shows it.

## Disclaimer

Unofficial tool, not affiliated with AO3 or the Organization for Transformative Works. It relies on AO3's page layout and may stop working if the site changes. Try a dry run first.

## Tests

Simulated tests live in [`tests/`](tests/README.md). They run in a headless browser and never contact AO3.

## License

[MIT](LICENSE)

# AO3 Bookmark Tools

A userscript for [Archive of Our Own](https://archiveofourown.org) for readers who keep two collections of bookmarks, for example "WIP" for works in progress and "TBR" for completed works to read. It does two things:

- **Add** a work to the right collection in one click, from the work's own page.
- **Move** completed works from one collection to the other in one go, instead of editing their bookmarks one by one.

## Features

- A button on a work's own page bookmarks it straight into the right collection: completed works go to your target collection, works in progress to the other one
- A button at the top of a collection's bookmarks moves every **completed work** to the target collection at once
- A button on each completed work moves just that one
- A bookmark's other collections are never touched
- Goes through every page of results
- Only edits your own bookmarks
- Keeps your bookmark notes and tags
- Dry run mode to preview the changes
- Optional limit on the number of bookmarks per run
- Waits 10 seconds between requests and backs off if AO3 asks it to slow down

## Install

1. Install [Tampermonkey](https://www.tampermonkey.net/).
2. Open [`ao3-bookmark-tools.user.js`](ao3-bookmark-tools.user.js), click **Raw**, then confirm the installation.

## Settings

The first time you click one of its buttons, the script asks for:

- the **target collection**: its short name, the part after `/collections/` in the URL
- an **optional collection** to remove works from when they move, such as your works-in-progress collection. Leave it empty to only add works to the target
- the **names shown on the buttons** ("TBR" and "WIP" by default)

They are remembered afterwards. To change them, click the Tampermonkey icon, then **Bookmark Tools settings…**, and reload the page. That menu also lets you choose whether the bookmarks the script creates are public (the default) or private.

## In a collection's bookmarks

1. Log in to AO3.
2. Open the bookmarks of a collection, for example your "WIP" collection. Any filter you apply is respected. There is no need to filter on completed works: the script adds `complete:true` to the search by itself, so it only reads the pages of completed works.
3. Click **Move completed → TBR** at the top of the list, next to AO3's own buttons. The script first checks the list: if no work is completed, it says so and stops. Otherwise it tells you how many it found and asks you to confirm. Progress is shown in the button.

To move a single work instead, click **Move to TBR** on its bookmark, between **Delete** and **Add To Collection**. You can click several in a row: they are queued.

### Move or add

The buttons say what they will do:

- **Move**: the bookmark is added to the target collection and removed from the optional collection. This is what you get on the optional collection's own page.
- **Add**: the bookmark is only added to the target collection, and nothing is removed. This is what you get on every other collection's page, or when no optional collection is set.

Either way, its other collections are left alone.

### Where the buttons appear

Only on the bookmarks of a collection, never on the list of all your bookmarks, and never on the target collection itself.

- **Move to TBR** (or **Add to TBR**) appears on your bookmarks of completed works that are not already in the target.
- **Move completed → TBR** appears on the optional collection's page if you set one. Otherwise **Add completed → TBR** appears on every collection's page.

### Dry run, add mode and other options

On the bookmarks of a collection, click the Tampermonkey icon, then **Move completed bookmarks…** It asks for:

- the collections and button names
- the mode: `move`, or `add` to never remove the work from the optional collection
- an optional maximum number of bookmarks
- **Cancel** for a dry run (nothing is modified), **OK** to save the changes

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

## Good to know

Keep the tab open until the summary appears. Details are in the browser console (F12).

Expect at least 10 seconds per page of completed works, then 10 seconds per bookmark. In a collection's bookmarks, works in progress are always ignored.

After a change, AO3 can take a minute or so before a collection's list shows it.

## Disclaimer

Unofficial tool, not affiliated with AO3 or the Organization for Transformative Works. It relies on AO3's page layout and may stop working if the site changes. Try a dry run first.

## License

[MIT](LICENSE)

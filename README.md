# AO3 Bookmark Mover

A userscript for [Archive of Our Own](https://archiveofourown.org). When works you follow are finished, it moves their bookmarks to another collection in one go, for example from your "WIP" collection to your "TBR" collection, instead of editing them one by one.

## Features

- Moves bookmarks of **completed works** to a target collection, such as "TBR"
- Optionally removes them from another collection, such as "WIP". Their other collections are never touched
- A button at the top of a collection's bookmarks moves every completed work at once
- A button on each completed work moves just that one
- Goes through every page of results
- Only edits your own bookmarks
- Keeps your bookmark notes and tags
- Dry run mode to preview the changes
- Optional limit on the number of bookmarks per run
- Waits 10 seconds between requests and backs off if AO3 asks it to slow down

## Install

1. Install [Tampermonkey](https://www.tampermonkey.net/).
2. Open [`ao3-bookmark-mover.user.js`](ao3-bookmark-mover.user.js), click **Raw**, then confirm the installation.

## Usage

1. Log in to AO3.
2. Open the bookmarks of a collection, for example your "WIP" collection. Any filter you apply is respected. There is no need to filter on completed works: the script adds `complete:true` to the search by itself, so it only reads the pages of completed works.
3. Click **Move completed → TBR** at the top of the list, next to AO3's own buttons. The script first checks the list: if no work is completed, it says so and stops. Otherwise it tells you how many it found and asks you to confirm. Progress is shown in the button.

To move a single work instead, click **Move to TBR** on its bookmark, next to **Edit**. You can click several in a row: they are queued.

### Move or copy

The buttons say what they will do:

- **Move**: the bookmark is added to the target collection and removed from the optional collection. This is what you get on the optional collection's own page.
- **Copy**: the bookmark is only added to the target collection, and nothing is removed. This is what you get on every other collection's page, or when no optional collection is set.

Either way, its other collections are left alone.

### Settings

The first time, the script asks for:

- the **target collection**: its short name, the part after `/collections/` in the URL
- an **optional collection** to remove works from when they move. Leave it empty to only add works to the target
- the **name shown on the buttons** ("TBR" by default)

They are remembered afterwards. To change them, use the Tampermonkey menu described below, then reload the page.

### Where the buttons appear

Only on the bookmarks of a collection, never on the list of all your bookmarks, and never on the target collection itself.

- **Move to TBR** (or **Copy to TBR**) appears on your bookmarks of completed works that are not already in the target.
- **Move completed → TBR** appears on the optional collection's page if you set one. Otherwise **Copy completed → TBR** appears on every collection's page.

### Dry run, add mode and other options

On the bookmarks of a collection, click the Tampermonkey icon, then **Move completed bookmarks…** It asks for:

- the settings above
- the mode: `move`, or `add` to never remove the work from the optional collection
- an optional maximum number of bookmarks
- **Cancel** for a dry run (nothing is modified), **OK** to save the changes

### Good to know

Keep the tab open until the summary appears. Details are in the browser console (F12).

Expect at least 10 seconds per page of completed works, then 10 seconds per bookmark. Works in progress are always ignored.

## Disclaimer

Unofficial tool, not affiliated with AO3 or the Organization for Transformative Works. It relies on AO3's page layout and may stop working if the site changes. Try a dry run first.

## License

[MIT](LICENSE)

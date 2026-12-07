# AO3 Bookmark Mover

A userscript for [Archive of Our Own](https://archiveofourown.org). When works in your "WIP" collection are finished, it moves their bookmarks to your "TBR" collection in one go, instead of editing them one by one.

## Features

- Moves bookmarks of **completed works** from one collection to another, or adds them to the second one while keeping the first
- A button at the top of your bookmark lists moves every completed work at once
- A button on each completed work moves just that one
- Goes through every page of results
- Only edits your own bookmarks that are in the source collection
- Keeps your bookmark notes and tags
- Dry run mode to preview the changes
- Optional limit on the number of bookmarks per run
- Waits 10 seconds between requests and backs off if AO3 asks it to slow down

## Install

1. Install [Tampermonkey](https://www.tampermonkey.net/).
2. Open [`ao3-bookmark-mover.user.js`](ao3-bookmark-mover.user.js), click **Raw**, then confirm the installation.

## Usage

1. Log in to AO3.
2. Open your source collection's bookmarks. Any filter you apply is respected. There is no need to filter on completed works: the script adds `complete:true` to the search by itself, so it only reads the pages of completed works.
3. Click **Move completed → TBR** at the top of the list, next to AO3's own buttons. The script first checks the list: if no work is completed, it says so and stops. Otherwise it tells you how many it found and asks you to confirm. Progress is shown in the button.

To move a single work instead, click **Move to TBR** on its bookmark, next to **Edit**. The button only appears on completed works. You can click several in a row: they are queued.

The first time, the script asks for the source and target collection short names (the part after `/collections/` in the URL) and for the name to show on the buttons ("TBR" by default). They are remembered afterwards.

### Dry run, add mode and other options

Click the Tampermonkey icon, then **Move completed bookmarks…** This is also where you change the saved collections. It asks for:

- the source and target collections, and the button name
- the mode: `move`, or `add` to keep the work in the source collection too
- an optional maximum number of bookmarks
- **Cancel** for a dry run (nothing is modified), **OK** to save the changes

### Good to know

Keep the tab open until the summary appears. Details are in the browser console (F12).

Expect at least 10 seconds per page of completed works, then 10 seconds per bookmark. Works in progress are always ignored.

## Disclaimer

Unofficial tool, not affiliated with AO3 or the Organization for Transformative Works. It relies on AO3's page layout and may stop working if the site changes. Try a dry run first.

## License

[MIT](LICENSE)

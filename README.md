# AO3 Bookmark Mover

A userscript for [Archive of Our Own](https://archiveofourown.org). When works in your "WIP" collection are finished, it moves their bookmarks to your "TBR" collection in one go, instead of editing them one by one.

## Features

- Moves bookmarks of **completed works** from one collection to another, or adds them to the second one while keeping the first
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
2. Open your source collection's bookmarks.
   - Optional, but faster on a large collection: type `complete:true` in **Search within results** and click **Sort and Filter**. The script then reads only the pages of completed works.
   - Any other filter you apply is respected too.
3. Click the Tampermonkey icon, then **Move completed bookmarks…**
4. Enter the source and target collection short names (the part after `/collections/` in the URL), the mode and an optional limit.
5. Choose **Cancel** at the last question for a dry run, **OK** to save the changes.

Keep the tab open until the summary appears. Details are in the browser console (F12).

Expect at least 10 seconds per page of results, then 10 seconds per bookmark. Works in progress are always ignored, with or without the filter.

## Disclaimer

Unofficial tool, not affiliated with AO3 or the Organization for Transformative Works. It relies on AO3's page layout and may stop working if the site changes. Try a dry run first.

## License

[MIT](LICENSE)

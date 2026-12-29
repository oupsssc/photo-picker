# Photo picker

A small web app for choosing a few photos out of many, alone or with other people.
Upload an album, select the photos you like, save them as a pick, and share a link so others can vote.

## Terms

Each word has one meaning, on screen and in the code.

| Term | Meaning |
|---|---|
| **Owner** | The person who made the album. Signs in. |
| **Guest** | A person who opened a shared link. Needs no account. |
| **Album** | All the photos the owner uploaded. |
| **Photos** | The left panel: the photos you can select from. |
| **Select / Selected** | To choose a photo / the right panel with the photos chosen so far. |
| **Pick** | A set of photos the owner saved under a name. It sits under its album in **Albums**. |
| **Vote** | The photos one person chose and sent. One per person for each album or pick. |
| **All votes** | Everyone's votes counted together. |
| **Heart** | A quick reaction to a photo that others see live. Not stored and not counted. |

| Button | Who | What it does |
|---|---|---|
| **Save pick** | Owner | Saves the selected photos as a pick under the open album or pick. |
| **Vote** | Owner and guests | Sends the selected photos as a vote. Voting again replaces it. |
| **♥** | Owner and guests | While it is on, clicking a photo sends a heart to everyone looking at the same album or pick. |

## How it works

1. The owner makes an album and sets how many photos to select.
2. The owner selects photos and saves them as a pick. Opening a pick shows only its photos, so it can be narrowed down again:

   ```
   Kiki            799 photos
   ├─ First cut    100
   │  ├─ Instagram  10
   │  └─ Print      20
   └─ Family        30
   ```

3. Every album and every pick has its own link, its own number to select and its own votes. A pick link shows only the photos of that pick.
4. **Votes** in the header lists who voted. Clicking a name shows only that person's vote, the checkboxes combine several, and **All votes** combines everyone. The photos are then sorted by votes, each with its number, while the owner keeps selecting. Clicking the name again brings back the usual order. The larger view of a photo lists who voted for it.

Good to know:

- A pick does not copy photos. Deleting a pick keeps the photos and the picks made from it. Deleting an album deletes everything in it.
- Removing photos from a pick does not change the picks made from it.
- Two picks under the same parent cannot have the same name.
- Guests never see each other's votes.
- When someone sends a heart to a photo further up or down, that edge of the photos glows pink.
- Rename or delete picks, and delete votes, with a right click in the list, the `⋯` button, or a long press on a phone.

## Setup

There is no build step. The app is plain HTML, CSS and JavaScript, with [Supabase](https://supabase.com) for sign-in, data and photo files.

1. Create a Supabase project and add your own user under **Authentication**. The first user is the admin.
2. Paste all of `schema.sql` into the **SQL Editor** and run it. Running it again is safe.
3. Put the project URL and the **publishable** key in `config.js`. Never put the secret key there.
4. Serve the folder with any static server, such as Live Server in VS Code, and open `index.html`.

## Files

| File | What is in it |
|---|---|
| `index.html`, `style.css` | The page and its look |
| `app.js` | Sign-in, albums, picks, votes, sharing and uploading |
| `picker.js` | Selecting photos: click, drag, larger view |
| `hearts.js` | Live hearts, over Supabase Realtime |
| `files.js`, `ui.js` | Small helpers |
| `schema.sql` | Tables and access rules |
| `config.js` | Supabase address and publishable key |

In the database, votes are kept in the `responses` table and sent with the `send_picks` function.

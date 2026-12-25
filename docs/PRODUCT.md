# What this site is for

The principles behind this copy of the Craft Suite, for anyone changing it, Claude included. When a change and this page disagree, stop and ask the maintainer.

## In one sentence
Open-source creative apps that open in a browser tab, free and with no account, and that Claude can work in when you choose to let it.

## Who it's for
- **Visitors** who want to edit a photo, a drawing or a spreadsheet without installing or paying for anything. Many aren't programmers. The main page and the guide are all the help they get.
- **People who use Claude** and want it to work in the apps with them. They bring their own relay.
- **Whoever maintains it.** It has to stay cheap to run and simple to update.

## Principles, most important first
1. **A visitor's files are theirs.** Work stays in their browser. The site only hands out the apps. See [THREAT_MODEL.md](THREAT_MODEL.md).
2. **Claude only when asked.** Nothing connects until someone presses Connect with their own token. The page shows that it is connected, and Disconnect and read-only mode are always there.
3. **Other people made the apps.** Say so plainly, credit them, and never look official. The site is independent of the ArtCraft team and of Tangency Labs, and it began as Derek Cheung's work.
4. **Official builds first.** An unmodified release beats a modified one. A modified build is kept only until the official one can do the same, and it carries no ArtCraft name or logo except the credit.
5. **Working beats newest.** These apps release several times a week, and new versions sometimes break. Update for a reason that matters: security, a crash or freeze, or Claude control. One app at a time, tried first, easy to undo.
6. **Cheap enough to give away.** Visitors must not be able to run up a bill. Small files are free to serve, and each person who uses Claude runs their own relay.
7. **Plain words.** The site, the guide, the release notes and every error say what happened and what to do next, for someone who has never seen the code.

## What it deliberately doesn't do
- Have accounts, collect statistics, or show ads.
- Store visitors' files online. Saving to a cloud database was considered and left out.
- Share the maintainer's relay. Visitors who want Claude set up their own, with the button in the guide.
- Fix or redesign the apps. Problems inside an app belong with the people who make it.
- Pretend something is ready. An app with no usable browser version gets a "Coming soon" card or none.
- Promise phones and tablets. The main page and guide work there; the apps need a computer.

## Deciding on a new app or feature
An app belongs if it is open source with a licence that allows this, has a stable browser build that can save a person's work, and its makers' rules on names and logos can be followed. If Claude can't use it, the card says so. A feature belongs if it helps someone open an app, keep their work, or let Claude help, and every promise in the threat model still holds.

## Done means
- `node tools/verify.mjs` passes and someone has looked at the pictures it saves. For an app update, `--all`.
- The guide and README cover anything a visitor or a relay owner would notice.
- The changelog says what changed in words a non-programmer understands, and whether relays need updating.
- After the release, someone has tried the change on the live site, and with the real Claude if it touches Claude control.

# Noob Photographer's Life

A one-page photo portfolio hosted free on GitHub Pages.

## First-time setup

1. Create a repository on GitHub with a `main` branch.
2. Upload everything in this folder, keeping the folder structure. Check that
   `.github/workflows/publish.yml` arrived.
3. In the repository: **Settings → Pages → Build and deployment → Source: GitHub Actions**.
4. Open the **Actions** tab, choose **Publish website**, then **Run workflow**.

The website address appears in the finished run and under Settings → Pages.

## Adding photos

On GitHub, open the `photos` folder → **Add file → Upload files** → **Commit changes**.
The site updates by itself a few minutes later.

| File name | What happens |
| --- | --- |
| `portrait.jpg` | Portrait in the About section |
| `morning-mist.jpg` | Gallery photo captioned "Morning mist" |
| `IMG_2041.jpg` | Gallery photo with no caption |

To write a caption without renaming a file, edit `captions.json`:

```json
{ "IMG_2041.jpg": "First light over the lake" }
```

## Privacy: please read

- On every push, GitHub runs `scripts/strip.py` and commits the cleaned photos
  back. GPS, serial numbers, owner names, comments and hidden thumbnails are
  removed. Camera model, date and exposure settings are kept.
- Because of that commit, run `git pull` before your next push from a computer.
- **The original you upload stays in the repository's history, with its location.**
  If the repository is public, anyone who looks through the history can get it.
  For sensitive shots, turn off location in your camera app (or the "include
  location" option when sharing) before uploading.
- iPhone HEIC files and videos are not accepted. They are not published **and not
  cleaned**. The run shows a red cross and names them, so you can delete them.
  Set an iPhone camera to "Most Compatible".
- Motion-photo video and HDR gain maps appended to a JPEG are removed.

## Where the full-size photos come from

Only the pages and small previews are uploaded to GitHub Pages. Full-size
viewing and downloading load the file straight from this repository, so:

- The repository has to stay public.
- GitHub's file server is not built for heavy traffic. If it slows down or
  refuses requests, the viewer keeps showing the 1600 px preview and a download
  may need another try.

## Limits

GitHub's web page accepts files up to 25 MB each. GitHub recommends keeping a
repository under about 1 GB.

## Personalising

- Name and tagline: `site/config.js`
- About text and quotes: `site/index.html`
- Colours: the top of `site/style.css`

## Preview on your computer

Building leaves your photo files untouched.

```powershell
pip install -r requirements.txt
```

```powershell
python scripts/build.py
```

```powershell
python -m http.server 8000 --directory dist
```

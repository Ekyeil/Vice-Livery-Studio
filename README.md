# Vice Livery Studio

Browse, extract and replace the vehicle liveries of GTA VI, without touching the game files.

![Two cars with custom liveries in the game](docs/in-game.jpg)

*Two custom liveries in the game.*

The same two liveries in the app:

| ’90 Elegy | Sultan |
| --- | --- |
| ![The Elegy livery as a flat image in the app](docs/livery-elegy.png) | ![The Sultan livery as a flat image in the app](docs/livery-sultan.png) |
| ![The Elegy livery on the car in the 3D preview](docs/livery-elegy-3d.png) | ![The Sultan livery on the car in the 3D preview](docs/livery-sultan-3d.png) |

![A car with its livery in the 3D preview](docs/preview-3d.png)

## What it does

- **Catalogue**: more than 200 vehicles and about 1,340 livery images, most with the names shown in the game. Search by car or by livery.
- **What the game offers**: each livery says whether a workshop sells it, whether it has to be unlocked, or whether it is only in the game files. One checkbox hides the last kind.
- **Preview**: see a livery on the 3D car or as a flat image, with the outline and name of each panel.
- **Recolourable designs**: shown with their starting colours, which you can change in the preview to try ideas.
- **Extract**: save any livery as a PNG, plus a `_guide.png` with the panel outlines to use as a layer.
- **Replace**: pick your PNG or drop it on the window, check it on the car, then install it. Save your file again and the preview updates.
- **Restore**: one button brings the original back.

The interface supports English, French and Simplified Chinese. On first launch, Chinese locales select 简体中文. Change languages in Settings at any time. Vehicle and livery names use the game’s Simplified Chinese texts when available and fall back to English.

![The flat image with panel outlines](docs/flat-outlines.png)

![A recolourable design with its starting colours](docs/design-colours.png)

## You need

- Windows 10 or 11
- Your own copy of the game 
- VODKA with its `vise-textures.asi` plugin, which loads the replaced images

## Install

1. Download the zip from the [Releases](../../releases) page and unzip it. Keep the whole folder together.
2. Run `livery-studio.exe`. The first start reads your game, which takes about ten seconds.
3. The game and VODKA folders are found automatically. If not, set them in **Folders and language**.

If the game sits directly at the root of the Windows drive (for example `C:\GTA6`), move it into a subfolder first.

## Make your own livery

1. Pick a car, then a livery, and click **Extract as PNG**.
2. Paint on the image. Hide the guide layer before you export.
3. Click **Replace with my image…**, check the preview, then **Install in the game**.
4. Restart the game.

Images are 2048 × 2048. Transparent areas show the car's paint.

## Standard Edition and workshop access

Studio defaults to **Standard**. One-Eyed Willie's Auto Shop sells Mystery Paint Job (#41) exclusively in Ultimate Edition. Standard mode blocks direct installation on that slot. Offers that also have a regular shop remain available. In **Folders and language**, choose **All editions** for direct installation on Ultimate, or expand **Workshop access** to classify other shops. Special liveries (#40) and unidentified shops start as unknown.

1. Turn off **Hide unavailable liveries** and select Mystery Paint Job. Open your own PNG or choose the existing replacement or stock image.
2. Under **Copy to a Standard slot**, choose a destination on the same vehicle. Review the target name, shared textures and unlock requirements.
3. Preview, then install. Restart the game and equip the **destination** livery. You can restore the destination independently and remove an earlier Mystery replacement from its own slot.

Studio prefers a compatible writable image slot. When only recolourable designs are available, it can approximate Mystery artwork with a design's colour zones. Expect fewer colours and less detail. One-colour designs use the car paint for contrast. Check the preview before installing. Other designs sharing the mask also change. Unidentified vehicle groups cannot be matched safely.

## Good to know

- Everything goes to `VODKA\mods\textures\livery_studio`. If another mod already replaces the same image, its file is renamed to `.off`, not deleted.
- What is offered, the likely workshop and the design colours are worked out from the game files. They have not all been checked in the game.
- The PNG of a **recolourable design** holds zones and shapes, not a picture. To put your own art on a car, replace a livery instead. Replacing a design has not been tried in the game yet.
- A few vehicles are not identified yet and only have the flat image.
- A game update can change the files this app reads.

## Local scripting

The [JSON CLI](cli/README.md) can extract panels, compose artwork, render and compare revisions, then plan, verify or undo an installation.

## Build from source

You need [Rust](https://rustup.rs).

```
cargo build --release
```

Then create a `tools` folder beside `livery-studio.exe` and put `openrage-cli.exe` and the `gta6_names` folder from OpenRage 0.9.0 in it. Both are required.

## Credits

- OpenRage (`openrage-cli`, MIT) reads the game archives
- [three.js](https://threejs.org) (MIT) draws the 3D preview
- [Tauri](https://tauri.app) runs the app
- Barlow font (OFL)

The code is under the [MIT licence](LICENSE). Not affiliated with Rockstar Games or Take-Two. No game files are included; the screenshots show artwork that belongs to its owners.

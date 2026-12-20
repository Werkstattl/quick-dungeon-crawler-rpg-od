<div align="center">
<img alt="Logo" src="./assets/icon/logo.webp" height="150px" ></img>
</div>

# Quick Dungeon Crawler on Demand

Quick Dungeon Crawler on Demand is an open-source endless dungeon crawler with randomized floors, enemies and loot.

[![Play in Browser](https://img.shields.io/badge/Play%20in-Browser-blue?logo=google-chrome&logoColor=white)](https://dungeon.werkstattl.com/)

When the path splits, choose your route. In combat, you can heal yourself as a Paladin or dodge the next attack as a Scout. Along the way, you can unlock companions who join you on future runs.

<div align="center">
  <img alt="In game screenshot" src="./assets/screenshots/combat.webp" width="350" />
</div>

The game is available for Android, iOS/iPadOS, macOS and Desktop platforms. You can find official releases of the game on:

<p>
  <a href="https://play.google.com/store/apps/details?id=com.thomaspeissl.quick_dungeon_crawler_od.twa"><img alt="Get it on Google Play" src="./assets/icon/google-play-badge.png" width="175" /></a>
  &nbsp;
  <a href="https://apps.apple.com/app/id6812062363"><img alt="Download on the App Store" src="https://developer.apple.com/assets/elements/badges/download-on-the-app-store.svg" width="156" /></a>
</p>

[![Play on itch.io](https://img.shields.io/badge/Play%20on-itch.io-red?logo=itch-io)](https://werkstattl.itch.io/quick-dungeon-crawler-on-demand)

If you like this game, please consider [supporting me on GitHub Sponsors](https://github.com/sponsors/7underlines)!

Issue reports of all kinds (bug reports, feature requests, etc.) are welcome.

## Can I move my save to another device?

On your old device, open **Menu → Export/Import Data** and select **Copy** under **Export Data**. On your new device, open the same menu, paste the full code under **Import Data**, select **Import** and confirm.

Importing replaces the save on the new device and resets the current dungeon run. You keep the inventory, equipped items, gold and permanent unlocks from your exported save.

## Playing Locally

To try the latest version from source you only need a small HTTP server. You can use
`npx serve` or Python's built-in web server:

```bash
npx serve
# or
python3 -m http.server
# or
php -S 127.0.0.1:4000
```

After running the server, open your browser at the shown address to play locally.

## Docker

Alternatively, you can run the game using Docker:

```bash
docker build -t quick-dungeon-crawler .
docker run --rm -p 8080:80 quick-dungeon-crawler
```

Open <http://localhost:8080> in your browser after starting the container.

## Contributing

Contributions are very welcome! Feel free to open issues and pull requests.
Please read and follow our [Code of Conduct](./CODE_OF_CONDUCT.md).


## Community

- [Official Subreddit](https://www.reddit.com/r/QuickDungeonCrawler/)
- [Official Discord Server](https://discord.gg/U4DvQT3qfQ)

## Credits

This game began as a fork of [Dungeon crawler on Demand](https://github.com/redpangilinan/dungeon-crawler-rpg-od) after the original developer announced they would no longer continue development and were open to someone else taking over.

- [Red Pangilinan](https://github.com/redpangilinan) - Original Creator
- [Ækashics](https://www.akashics.moe/) - Monster sprites and companion portraits adapted from the [Librarium Ultrapack](https://aekashics.itch.io/aekashics-librarium-librarium-static-batch-megapack). Artwork remains the artist's property and is not covered by the code license. [Terms of use](https://docs.google.com/document/d/1b4FCbU6b3E3E4I_4IdO5gbl4njpb-3_Cgy-d9bMycB8/edit?usp=sharing).
- [Leohpaz](https://leohpaz.itch.io/) - RPG SFX
- [phoenix1291](https://phoenix1291.itch.io/sound-effects-pack-2) - Level up SFX
- [Leviathan_Music](https://soundcloud.com/leviathan254) - Battle Music
- [Sara Garrard](https://sonatina.itch.io/letsadventure) - Dungeon Music
- [Sara Garrard](https://sonatina.itch.io/) - Village Music: “Andante (Town Theme)” from [Cosy Café BGMs](https://sonatina.itch.io/cosy-cafe-bgms), © 2025 Sara Garrard. Used under the pack's terms; not covered by the game's code license.

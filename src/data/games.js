// Single source for the Games & XR shelf (home page + /games).
// To add a title: copy an entry, give it a unique `id`, pick a `motif`
// from src/components/games/GameCover.jsx, and list the ways to play.
//
// platforms: "browser" | "vr" | "ar" | "horizon"
// status:    "live" | "coming"
// altLinks:  optional extra places to play, e.g. [{ label, url }]
// free:      true for the one game anyone can play without the Games Pass.
//            Every other title is listed as part of the Games Pass.
//
// Age rating (required on every game; see src/lib/ageRatings.js and /game-safety):
// rating:      "all" | "10+" | "13+" | "17+" | "18+"
// descriptors: what earns the rating, e.g. ["Horror", "Blood"]
// warnings:    things to know before playing, e.g. jump scares or motion sickness
// online:      features that connect players or send data off the device
// kidSafe:     false when an online feature (sign-up, chat, public posts) is
//              still on for players under 13. Those games stay locked for
//              under-13s until the game honors the pg_mode=kid launch flag.
// kidMode:     true when the game itself switches its online features and
//              mature pages off when opened with pg_mode=kid. The age check
//              is still asked before launch, so the game gets the right mode.
// review:      a note shown while PenGame hasn't checked the game yet

export const PLATFORMS = {
  browser: "Browser",
  vr: "VR headset",
  ar: "Phone AR",
  horizon: "Horizon Worlds",
};

export const GAMES = [
  {
    id: "queen-of-the-seas",
    image: "/game-art/queen-of-the-seas.webp",
    title: "Queen of the Seas",
    tagline: "Dive into a world of ocean puzzles with Dr. Janice Miller.",
    description: "Explore 302 underwater expeditions, combine powerful gems, and earn treasure. Visit Ocean Arcade for crystal Reef Blocks, Memory Dive, and Pearl Sprint, or explore the AR/VR Treasure Dive.",
    url: "https://mrimagemakers.github.io/QueenoftheSeas/",
    altLinks: [{ label: "AR / VR Treasure Dive", url: "https://mrimagemakers.github.io/QueenoftheSeas/treasure-dive.html" }],
    platforms: ["browser", "vr", "ar"],
    status: "live",
    rating: "all",
    descriptors: ["Mild cartoon action"],
    online: ["Saves and game events run through Mindblown, an outside game service"],
    motif: "wave",
    ground: "#063c50",
    featured: true,
    free: true,
  },
  {
    id: "coloring-odyssey",
    image: "/game-art/coloring-odyssey.jpg",
    title: "Coloring Odyssey",
    tagline: "Find your colors in a mindful art studio.",
    description: "Explore themed coloring pages, create with friends on a shared canvas, or relax with a guided coloring session in your browser or VR headset.",
    url: "https://mrimagemakers.github.io/Coloring-Odyssey/",
    platforms: ["browser", "vr"],
    status: "live",
    rating: "all",
    descriptors: ["Horror art in the Halloween Haunts collection (hidden for players under 13)"],
    online: ["Online community with email sign-up and public posts (off for players under 13)", "Shared canvas with invited friends (off for players under 13)"],
    kidMode: true,
    motif: "pen",
    ground: "#211438",
    featured: true,
  },
  {
    id: "world-of-coasters",
    image: "/game-art/world-of-coasters.webp",
    title: "World of Coasters",
    tagline: "Ride themed roller coasters around the world and beyond it.",
    description:
      "A VR coaster park with themed worlds linked from one central hub. Start with the Great Wall Run, Galactic Gravity, and Atlantis Deep Dive.",
    url: "https://mrimagemakers.github.io/WorldofCoasters/",
    platforms: ["browser", "vr"],
    status: "live",
    rating: "all",
    descriptors: ["Mild arcade target shooting"],
    warnings: ["Fast coaster motion in VR can cause motion sickness"],
    motif: "loop",
    ground: "#1B1446",
    featured: true,
  },
  {
    id: "cruising-usa",
    image: "/game-art/cruising-usa.webp",
    title: "Overdrive America",
    tagline: "Take the wheel on a 3D road trip across America.",
    description:
      "A 3D driving game you can play on your phone, your computer, or in a headset.",
    url: "https://mrimagemakers.github.io/CrusingUSA/",
    platforms: ["browser", "vr"],
    status: "live",
    rating: "all",
    descriptors: [],
    warnings: ["Fast driving motion in VR can cause motion sickness"],
    motif: "road",
    ground: "#3A1A12",
    featured: true,
  },
  {
    id: "first-flight",
    image: "/game-art/first-flight.webp",
    title: "First Flight",
    tagline: "Learn to fly, then explore careers in aviation.",
    description:
      "An aviation learning simulator and careers hub, with an AR mode for phones.",
    url: "https://mrimagemakers.github.io/FirstFlight/ar.html",
    platforms: ["browser", "vr", "ar"],
    status: "live",
    rating: "all",
    descriptors: [],
    warnings: ["Flight motion in VR can cause motion sickness"],
    motif: "flight",
    ground: "#0E2C4A",
    featured: true,
  },
  {
    id: "great-outdoors",
    image: "/game-art/great-outdoors.webp",
    title: "Great Outdoors Adventure",
    tagline: "Drive the backcountry and spot wildlife along the way.",
    description: "A driving and wildlife game set in open country. Play in your browser, in a VR headset, or in AR on your phone.",
    url: "https://mrimagemakers.github.io/GreatOutdoorsAdventure/",
    platforms: ["browser", "vr", "ar"],
    status: "live",
    rating: "13+",
    descriptors: ["Violence", "Hunting with realistic firearms"],
    warnings: ["Animals can be wounded, and a wounded bear may charge"],
    motif: "peaks",
    ground: "#143424",
    featured: true,
  },
  {
    id: "nias-world",
    image: "/game-art/nias-world.webp",
    title: "Nia’s Number Garden World",
    tagline: "Step into the Number Garden from the Bright Minds Explorers book.",
    description:
      "A 3D learning world for young readers, with Nia and her friends from Nia & the Number Garden.",
    url: "https://mrimagemakers.github.io/NiasVRWorld/",
    platforms: ["browser", "vr", "ar"],
    status: "live",
    rating: "all",
    descriptors: [],
    motif: "garden",
    ground: "#0F3B36",
    book: { title: "Nia & the Number Garden", url: "https://niasnumbergarden.shop" },
    featured: true,
  },
  {
    id: "ravenbrook",
    image: "/game-art/ravenbrook.webp",
    title: "Ravenbrook Manor",
    tagline: "Survive the night in the town from Halloween Haunts.",
    description:
      "A survival-horror game based on the Halloween Haunts coloring book. Play the web version in your browser or VR headset, or join the multiplayer world in Meta Horizon Worlds.",
    url: "https://mrimagemakers.github.io/RavenbrookManor/",
    altLinks: [
      { label: "Open in Horizon Worlds", url: "https://horizon.meta.com/world/10163428610499954/" },
    ],
    platforms: ["browser", "vr", "horizon"],
    status: "live",
    rating: "18+",
    descriptors: ["Horror", "Blood", "Violence"],
    warnings: ["Jump scares", "Flashing lights (adjustable in the game's settings)"],
    online: ["Multiplayer in Meta Horizon Worlds, under Meta's own rules"],
    motif: "manor",
    ground: "#24112A",
    book: {
      title: "Halloween Haunts",
      url: "https://www.amazon.com/Halloween-Haunts-Spooky-Coloring-Adventure/dp/B0CKS6DVFM",
    },
    featured: true,
  },
  {
    id: "turn-up-music",
    image: "/game-art/turn-up-music.webp",
    title: "Turn Up Music",
    tagline: "Internet radio with a VR lounge to listen and relax.",
    description: "Stream stations, share music, and hang out in the VR lounge.",
    url: "https://turnupmusic.online",
    platforms: ["browser", "vr"],
    status: "live",
    rating: "13+",
    descriptors: ["Unfiltered internet radio: stations may play explicit lyrics", "Nightlife setting"],
    online: ["Parties and voice chat (the app switches these off for players under 18)"],
    motif: "wave",
    ground: "#2A0F33",
  },
  {
    id: "storyscape-xr",
    image: "/game-art/storyscape-xr.webp",
    title: "StoryScape XR",
    tagline: "Read, watch, and play inside virtual rooms.",
    description:
      "Enjoy ebooks, flipbooks, video, music, and games in immersive reading spaces.",
    url: "https://storyscapexr.com",
    platforms: ["browser", "vr", "ar"],
    status: "live",
    rating: "13+",
    descriptors: [],
    online: ["Live voice chat with other readers in shared rooms", "Shareable room invites"],
    motif: "pages",
    ground: "#13294B",
  },
  {
    id: "rap-iq-city",
    image: "/game-art/rap-iq-city.webp",
    title: "Rap IQ City",
    tagline: "Test your hip-hop knowledge and earn Beat Coins.",
    description: "A hip-hop trivia game. Score 800+ Beat Coins in All City mode.",
    url: "https://claude.ai/public/artifacts/192a190c-d963-4445-aeaa-8d6ec6945248",
    platforms: ["browser"],
    status: "live",
    rating: "13+",
    descriptors: ["Hip-hop references"],
    review: "Not yet reviewed by PenGame. Rated 13+ until it is.",
    motif: "mic",
    ground: "#3B2A0A",
  },
  {
    id: "atl-nightclub-mogul",
    image: "/game-art/atl-nightclub-mogul.webp",
    title: "ATL Nightclub Mogul",
    tagline: "Work every job in the club, then buy Atlanta's hottest venues.",
    description:
      "Bartend, run the door, and DJ real shifts at Club Mogul, then buy Atlanta venues, hire staff, and host live nights your friends can join.",
    url: "https://mrimagemakers.github.io/ATLESCAPE/nightlife.html",
    platforms: ["browser", "vr"],
    status: "live",
    rating: "18+",
    descriptors: ["Use of alcohol", "Drug references", "Violence", "Crime"],
    online: ["Online multiplayer rooms with friends", "Saves and game events run through Mindblown, an outside game service"],
    motif: "mic",
    ground: "#2A0F1E",
  },
  {
    id: "about-last-night",
    image: "/game-art/about-last-night.webp",
    title: "About Last Night",
    tagline: "4:17 AM. You wake up in a hospital with someone else's name.",
    description:
      "A horror mystery from The Hollow Legion. Piece together what happened last night in your browser or a VR headset, or gather evidence in AR. Works with a game controller.",
    url: "https://mrimagemakers.github.io/AboutLastNight/",
    platforms: ["browser", "vr", "ar"],
    status: "live",
    rating: "17+",
    descriptors: ["Horror", "Violence", "Disturbing themes"],
    warnings: ["Jump scares"],
    motif: "manor",
    ground: "#0D2024",
  },
  {
    id: "hues-got-flow",
    image: "/game-art/hues-got-flow.webp",
    title: "Hue’s Got Flow: The Coloring Odyssey",
    tagline: "Paint the city back to life with Hue’s Golden Magic Pen.",
    description:
      "A browser and VR game based on the hip-hop coloring book.",
    url: "https://mrimagemakers.github.io/HuesColoringOdyssey/",
    platforms: ["browser", "vr"],
    status: "live",
    rating: "10+",
    descriptors: ["Fantasy violence (cartoon paint blasts)"],
    motif: "pen",
    ground: "#0B2A3F",
    book: {
      title: "Hue’s Got Flow",
      url: "https://www.amazon.com/Hues-Got-Flow-Hip-Hop-Coloring/dp/B0CFDKNZXZ",
    },
  },
];

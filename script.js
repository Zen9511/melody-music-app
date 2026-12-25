


/* =================================
   MELODY MUSIC APP - VERSION 3.0
================================= */

// =================================
// CONFIGURATION
// =================================

// Replace with your own Jamendo Client ID.
const JAMENDO_CLIENT_ID = "YOUR_JAMENDO_CLIENT_ID";

const JAMENDO_API =
  "https://api.jamendo.com/v3.0/tracks/";

// =================================
// ELEMENTS
// =================================

const audio = document.getElementById("audioPlayer");
const fileInput = document.getElementById("musicFiles");
const songList = document.getElementById("songList");
const searchInput = document.getElementById("searchInput");
const onlineResults = document.getElementById("onlineResults");

let songs = [];
let currentSong = null;
let currentSource = null;
let searchTimer = null;
let toastTimer = null;

let recentSongs = [];

let favorites = JSON.parse(
  localStorage.getItem("melodyFavorites") || "[]"
);

// =================================
// NOTIFICATIONS
// =================================

function showMessage(message) {
  const toast = document.getElementById("toast");

  toast.textContent = message;
  toast.style.display = "block";

  clearTimeout(toastTimer);

  toastTimer = setTimeout(() => {
    toast.style.display = "none";
  }, 2500);
}

// =================================
// INDEXEDDB DATABASE
// =================================

const DB_NAME = "MelodyMusicDB";
const STORE_NAME = "music";

let melodyDB;

function openMelodyDB() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);

    request.onupgradeneeded = event => {
      const db = event.target.result;

      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, {
          keyPath: "id",
          autoIncrement: true
        });
      }
    };

    request.onsuccess = () => {
      melodyDB = request.result;
      resolve(melodyDB);
    };

    request.onerror = () => reject(request.error);
  });
}

function saveMusic(file) {
  return new Promise((resolve, reject) => {
    const transaction = melodyDB.transaction(
      STORE_NAME,
      "readwrite"
    );

    const request = transaction.objectStore(STORE_NAME).add({
      name: file.name.replace(/\.[^/.]+$/, ""),
      artist: "Local music",
      blob: file,
      size: file.size,
      dateAdded: Date.now()
    });

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function loadSavedMusic() {
  return new Promise((resolve, reject) => {
    const transaction = melodyDB.transaction(
      STORE_NAME,
      "readonly"
    );

    const request = transaction
      .objectStore(STORE_NAME)
      .getAll();

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function deleteSavedMusic(id) {
  return new Promise((resolve, reject) => {
    const transaction = melodyDB.transaction(
      STORE_NAME,
      "readwrite"
    );

    const request = transaction
      .objectStore(STORE_NAME)
      .delete(id);

    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
  });
}

// =================================
// IMPORT LOCAL MUSIC
// =================================

fileInput.addEventListener("change", async function() {
  const files = Array.from(this.files || []);

  let imported = 0;

  try {
    for (const file of files) {
      if (!file.type.startsWith("audio/")) continue;

      const exists = songs.some(song =>
        song.name === file.name.replace(/\.[^/.]+$/, "") &&
        song.size === file.size
      );

      if (exists) continue;

      const id = await saveMusic(file);

      songs.push({
        id,
        name: file.name.replace(/\.[^/.]+$/, ""),
        artist: "Local music",
        blob: file,
        size: file.size,
        url: URL.createObjectURL(file),
        type: "local"
      });

      imported++;
    }

    renderSongs();
    showMessage(imported + " song(s) saved!");

  } catch (error) {
    console.error(error);
    showMessage("Unable to save music.");
  }

  this.value = "";
});

// =================================
// DISPLAY LOCAL SONGS
// =================================

function renderSongs() {
  songList.innerHTML = "";

  if (!songs.length) {
    songList.innerHTML = `
      <div class="empty-library">
        <span>🎧</span>
        <p>No songs added yet.</p>
      </div>
    `;
    return;
  }

  songs.forEach(song => {
    const item = document.createElement("div");
    item.className = "song";

    const cover = document.createElement("div");
    cover.className = "album-cover";
    cover.textContent = "♫";

    const details = document.createElement("div");
    details.className = "song-details";

    const title = document.createElement("strong");
    title.textContent = song.name;

    const artist = document.createElement("span");
    artist.textContent = song.artist;

    const play = document.createElement("button");
    play.className = "song-play";
    play.textContent = "▶";
    play.onclick = () => playLocalSong(song.id);

    const remove = document.createElement("button");
    remove.className = "song-play";
    remove.textContent = "×";
    remove.title = "Delete song";
    remove.onclick = () => removeSong(song.id);

    details.append(title, artist);
    item.append(cover, details, play, remove);

    songList.appendChild(item);
  });
}

// =================================
// PLAY LOCAL MUSIC
// =================================

function playLocalSong(id) {
  const song = songs.find(item => item.id === id);

  if (!song) return;

  currentSong = song;
  currentSource = "local";

  audio.src = song.url;

  setPlayerInfo(song.name, song.artist, null);

  audio.play()
    .then(updatePlayer)
    .catch(() => showMessage("Unable to play this song."));

  addRecent(song.name, song.artist, null);
}

// =================================
// REMOVE LOCAL SONG
// =================================

async function removeSong(id) {
  const song = songs.find(item => item.id === id);

  if (!song) return;

  if (currentSong && currentSong.id === id) {
    audio.pause();
    audio.removeAttribute("src");
    audio.load();

    currentSong = null;
    currentSource = null;

    setPlayerInfo("Nothing playing", "Choose a song", null);
  }

  URL.revokeObjectURL(song.url);

  try {
    await deleteSavedMusic(id);

    songs = songs.filter(item => item.id !== id);

    renderSongs();

    showMessage("Song deleted.");

  } catch (error) {
    showMessage("Unable to delete song.");
  }
}

// =================================
// JAMENDO ONLINE SEARCH
// =================================

searchInput.addEventListener("input", function() {
  const query = this.value.trim();

  document.getElementById("clearSearch").style.display =
    query ? "block" : "none";

  clearTimeout(searchTimer);

  if (query.length < 2) {
    onlineResults.innerHTML = `
      <p class="search-hint">
        Search songs and artists on Jamendo.
      </p>
    `;
    return;
  }

  onlineResults.innerHTML = `
    <p class="search-status">Searching Jamendo...</p>
  `;

  searchTimer = setTimeout(() => {
    searchOnlineMusic(query);
  }, 500);
});

// =================================
// SEARCH JAMENDO API
// =================================

async function searchOnlineMusic(query) {
  if (JAMENDO_CLIENT_ID === "YOUR_JAMENDO_CLIENT_ID") {
    onlineResults.innerHTML = `
      <p class="search-status">
        Add your Jamendo Client ID in script.js first.
      </p>
    `;
    return;
  }

  try {
    const params = new URLSearchParams({
      client_id: JAMENDO_CLIENT_ID,
      format: "json",
      namesearch: query,
      limit: "25",
      audioformat: "mp32",
      imagesize: "100"
    });

    const response = await fetch(
      JAMENDO_API + "?" + params.toString()
    );

    if (!response.ok) {
      throw new Error("API request failed");
    }

    const data = await response.json();

    if (searchInput.value.trim() !== query) return;

    if (data.headers?.status !== "success") {
      throw new Error(
        data.headers?.error_message || "Jamendo API error"
      );
    }

    displayOnlineResults(data.results || []);

  } catch (error) {
    console.error("Jamendo error:", error);

    onlineResults.innerHTML = `
      <p class="search-status">
        Search failed. Check your internet and Client ID.
      </p>
    `;
  }
}

// =================================
// DISPLAY ONLINE RESULTS
// =================================

function displayOnlineResults(results) {
  onlineResults.innerHTML = "";

  if (!results.length) {
    onlineResults.innerHTML = `
      <p class="search-status">No songs found.</p>
    `;
    return;
  }

  results.forEach(song => {
    const item = document.createElement("div");
    item.className = "online-song";

    const image = document.createElement("img");
    image.src = song.image || song.album_image || "";
    image.alt = "Album artwork";

    const info = document.createElement("div");
    info.className = "online-song-info";

    const title = document.createElement("strong");
    title.textContent = song.name || "Unknown song";

    const artist = document.createElement("span");
    artist.textContent =
      (song.artist_name || "Unknown artist") +
      " • " + formatTime(song.duration);

    const play = document.createElement("button");
    play.textContent = "▶";
    play.onclick = () => playJamendoTrack(song);

    info.append(title, artist);
    item.append(image, info, play);

    onlineResults.appendChild(item);
  });
}

// =================================
// PLAY JAMENDO STREAM
// =================================

function playJamendoTrack(song) {
  if (!song.audio) {
    showMessage("Stream unavailable for this track.");
    return;
  }

  currentSong = song;
  currentSource = "jamendo";

  audio.src = song.audio;

  setPlayerInfo(
    song.name,
    song.artist_name,
    song.image || song.album_image
  );

  audio.play()
    .then(updatePlayer)
    .catch(error => {
      console.error(error);
      showMessage("Unable to play this track.");
    });

  addRecent(
    song.name,
    song.artist_name,
    song.image || song.album_image
  );
}

// =================================
// PLAYER INFORMATION
// =================================

function setPlayerInfo(name, artist, artwork) {
  document.getElementById("playerTitle").textContent =
    name || "Unknown song";

  document.getElementById("playerArtist").textContent =
    artist || "Unknown artist";

  const cover = document.getElementById("playerCover");

  cover.innerHTML = "";

  if (artwork) {
    const image = document.createElement("img");
    image.src = artwork;
    image.alt = "Album artwork";

    cover.appendChild(image);
  } else {
    cover.textContent = "♫";
  }

  updateFavoriteButton();
}

function updatePlayer() {
  document.getElementById("playButton").textContent =
    audio.paused ? "▶" : "Ⅱ";
}

// =================================
// PLAY / PAUSE
// =================================

function togglePlay() {
  if (!audio.src) {
    showMessage("Choose a song first!");
    return;
  }

  if (audio.paused) {
    audio.play()
      .then(updatePlayer)
      .catch(() => showMessage("Unable to play."));
  } else {
    audio.pause();
    updatePlayer();
  }
}

// =================================
// NEXT / PREVIOUS
// =================================

function nextSong() {
  if (currentSource !== "local" || !currentSong) {
    showMessage("Next online track is not available.");
    return;
  }

  const index = songs.findIndex(
    song => song.id === currentSong.id
  );

  if (songs.length > 0) {
    const next = (index + 1) % songs.length;
    playLocalSong(songs[next].id);
  }
}

function previousSong() {
  if (currentSource !== "local" || !currentSong) {
    showMessage("Previous online track is not available.");
    return;
  }

  const index = songs.findIndex(
    song => song.id === currentSong.id
  );

  if (songs.length > 0) {
    const previous =
      (index - 1 + songs.length) % songs.length;

    playLocalSong(songs[previous].id);
  }
}

// =================================
// AUDIO PROGRESS
// =================================

audio.addEventListener("timeupdate", () => {
  if (!Number.isFinite(audio.duration) || audio.duration <= 0) {
    return;
  }

  document.getElementById("progress").value =
    (audio.currentTime / audio.duration) * 100;

  document.getElementById("currentTime").textContent =
    formatTime(audio.currentTime);

  document.getElementById("duration").textContent =
    formatTime(audio.duration);
});

document.getElementById("progress")
  .addEventListener("input", function() {
    if (Number.isFinite(audio.duration)) {
      audio.currentTime =
        (this.value / 100) * audio.duration;
    }
  });

function formatTime(seconds) {
  if (!Number.isFinite(seconds)) return "0:00";

  const minutes = Math.floor(seconds / 60);
  const remaining = Math.floor(seconds % 60);

  return minutes + ":" +
    String(remaining).padStart(2, "0");
}

// =================================
// AUDIO EVENTS
// =================================

audio.addEventListener("play", updatePlayer);
audio.addEventListener("pause", updatePlayer);

audio.addEventListener("ended", () => {
  if (currentSource === "local") {
    nextSong();
  } else {
    updatePlayer();
  }
});

audio.addEventListener("error", () => {
  if (currentSong) {
    showMessage("This audio stream is unavailable.");
  }
});

// =================================
// RECENTLY PLAYED
// =================================

function addRecent(name, artist, artwork) {
  recentSongs = recentSongs.filter(
    item => item.name !== name || item.artist !== artist
  );

  recentSongs.unshift({ name, artist, artwork });

  recentSongs = recentSongs.slice(0, 10);

  renderRecentSongs();
}

function renderRecentSongs() {
  const list = document.getElementById("recentList");

  list.innerHTML = "";

  if (!recentSongs.length) {
    list.innerHTML = `
      <div class="empty-state">
        <div class="empty-icon">♫</div>
        <h3>Your music starts here</h3>
        <p>Your recently played songs will appear here.</p>
      </div>
    `;
    return;
  }

  recentSongs.forEach(song => {
    const item = document.createElement("div");
    item.className = "recent-item";

    const image = document.createElement("img");
    image.src = song.artwork || "";
    image.alt = "Album artwork";

    const info = document.createElement("div");

    const title = document.createElement("strong");
    title.textContent = song.name;

    const artist = document.createElement("span");
    artist.textContent = song.artist;
    artist.style.color = "#999bad";
    artist.style.fontSize = "12px";

    info.append(title, artist);
    item.append(image, info);

    list.appendChild(item);
  });
}

// =================================
// FAVORITES
// =================================

function getCurrentFavoriteKey() {
  if (!currentSong) return null;

  if (currentSource === "local") {
    return "local:" + currentSong.id;
  }

  if (currentSource === "jamendo") {
    return "jamendo:" + currentSong.id;
  }

  return null;
}

function toggleFavorite() {
  const key = getCurrentFavoriteKey();

  if (!key) {
    showMessage("Play a song first.");
    return;
  }

  if (favorites.includes(key)) {
    favorites = favorites.filter(item => item !== key);
    showMessage("Removed from favorites.");
  } else {
    favorites.push(key);
    showMessage("Added to favorites!");
  }

  localStorage.setItem(
    "melodyFavorites",
    JSON.stringify(favorites)
  );

  updateFavoriteButton();
  renderFavorites();
}

function updateFavoriteButton() {
  const key = getCurrentFavoriteKey();

  document.getElementById("favoriteButton").textContent =
    key && favorites.includes(key) ? "♥" : "♡";
}

function renderFavorites() {
  const list = document.getElementById("favoritesList");

  list.innerHTML = "";

  const favoriteSongs = favorites.map(key => {
    const [type, id] = key.split(":");

    if (type === "local") {
      return songs.find(song => song.id === Number(id));
    }

    return null;
  }).filter(Boolean);

  if (!favoriteSongs.length) {
    list.innerHTML = `
      <p class="search-hint">
        Your local favorite songs will appear here.
      </p>
    `;
    return;
  }

  favoriteSongs.forEach(song => {
    const item = document.createElement("div");
    item.className = "song";

    const cover = document.createElement("div");
    cover.className = "song-cover";
    cover.textContent = "♫";

    const info = document.createElement("div");
    info.className = "song-details";

    const title = document.createElement("strong");
    title.textContent = song.name;

    const artist = document.createElement("span");
    artist.textContent = song.artist;

    const play = document.createElement("button");
    play.className = "song-play";
    play.textContent = "▶";
    play.onclick = () => playLocalSong(song.id);

    info.append(title, artist);
    item.append(cover, info, play);

    list.appendChild(item);
  });
}

// =================================
// SEARCH CLEAR BUTTON
// =================================

document.getElementById("clearSearch")
  .addEventListener("click", () => {
    searchInput.value = "";

    onlineResults.innerHTML = `
      <p class="search-hint">
        Search songs and artists on Jamendo.
      </p>
    `;

    document.getElementById("clearSearch").style.display = "none";
    searchInput.focus();
  });

// =================================
// NAVIGATION
// =================================

function setActive(button) {
  document.querySelectorAll(".nav-item")
    .forEach(item => item.classList.remove("active"));

  if (button) button.classList.add("active");
}

function goHome(button) {
  setActive(button);

  window.scrollTo({
    top: 0,
    behavior: "smooth"
  });
}

function focusSearch(button) {
  setActive(button);

  searchInput.focus();

  window.scrollTo({
    top: 0,
    behavior: "smooth"
  });
}

function openImport(button) {
  if (button && button.classList.contains("nav-item")) {
    setActive(button);
  }

  fileInput.click();
}

// =================================
// START MELODY
// =================================

async function initializeMelody() {
  try {
    await openMelodyDB();

    const savedSongs = await loadSavedMusic();

    songs = savedSongs.map(song => ({
      ...song,
      url: URL.createObjectURL(song.blob),
      type: "local"
    }));

    renderSongs();
    renderRecentSongs();
    renderFavorites();

    console.log("Melody database connected!");

  } catch (error) {
    console.error("Melody database error:", error);

    showMessage("Unable to open music database.");
  }
}

initializeMelody();

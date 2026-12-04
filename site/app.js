(() => {
  const $ = (id) => document.getElementById(id);
  const site = window.SITE || {};
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;

  document.querySelectorAll("[data-text]").forEach((el) => {
    if (site[el.dataset.text]) el.textContent = site[el.dataset.text];
  });

  /* soft fade-in on scroll */
  const observer = new IntersectionObserver((entries) => {
    entries.forEach((entry) => {
      if (entry.isIntersecting) {
        entry.target.classList.add("visible");
        observer.unobserve(entry.target);
      }
    });
  }, { rootMargin: "0px 0px -10% 0px" });
  document.querySelectorAll(".reveal").forEach((el) => observer.observe(el));

  /* quotes, one at a time */
  const quotes = [...document.querySelectorAll(".quote-stack blockquote")];
  const quoteArea = document.querySelector(".quotes");
  let current = 0;
  const nextQuote = () => {
    quotes[current].classList.remove("active");
    current = (current + 1) % quotes.length;
    quotes[current].classList.add("active");
  };
  let autoQuotes = !calm;
  $("quote-next").addEventListener("click", () => { autoQuotes = false; nextQuote(); });
  setInterval(() => {
    if (autoQuotes && !quoteArea.matches(":hover, :focus-within")) nextQuote();
  }, 7000);

  /* menu */
  const menu = $("menu");
  const setMenu = (open) => {
    menu.hidden = !open;
    $("menu-toggle").setAttribute("aria-expanded", String(open));
  };
  $("menu-toggle").addEventListener("click", () => setMenu(menu.hidden));
  addEventListener("click", (event) => {
    if (!menu.hidden && !event.target.closest("#menu-toggle")) setMenu(false);
  });
  addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !menu.hidden) { setMenu(false); $("menu-toggle").focus(); }
  });

  /* gallery */
  const grid = $("grid");
  let photos = [];
  const describe = (photo) => photo.caption ||
    (photo.details.Taken ? `Photograph taken ${photo.details.Taken}` : "Untitled photograph");

  // each list is one row; the numbers are the relative widths of its photos
  const WIDE = [[1.05, 1.62, 0.84], [1.25, 1.34, 0.93], [1.93, 1.65], [1.29, 1.11, 1.08]];
  const NARROW = [[1, 1.25], [1.25, 1], [1]];
  const narrow = matchMedia("(max-width: 700px)");
  const batch = () => (narrow.matches ? 10 : 11); // always ends on a complete row

  const cards = new Map();
  let byDate = [];
  let shown = 0;

  function makeCard(photo) {
    const card = document.createElement("li");
    const button = Object.assign(document.createElement("button"), { type: "button" });
    const img = document.createElement("img");
    Object.assign(img, { loading: "lazy", decoding: "async", alt: describe(photo) });
    button.append(img);
    const over = document.createElement("span"); // appears on hover
    over.className = "over";
    [photo.caption, photo.phone].filter(Boolean).forEach((text) => {
      over.append(Object.assign(document.createElement("span"), { textContent: text }));
    });
    button.append(over);
    button.addEventListener("click", () => openViewer(photos.indexOf(photo)));
    card.append(button);
    card.dataset.srcset = photo.srcset;
    card.dataset.src = photo.small;
    return card;
  }

  function layout() {
    const pattern = narrow.matches ? NARROW : WIDE;
    const list = [...grid.children];
    for (let i = 0, row = 0; i < list.length; row++) {
      const weights = pattern[row % pattern.length];
      const left = list.length - i;
      let count = Math.min(weights.length, left);
      // on wide screens never leave one photo stranded on the last row
      if (!narrow.matches && left - count === 1) count += count === 3 ? -1 : 1;
      const share = Array.from({ length: count }, (_, k) => weights[k] ?? 1);
      const total = share.reduce((sum, w) => sum + w, 0);
      share.forEach((w, k) => {
        const card = list[i + k];
        card.className = count === 1 ? "card solo" : "card";
        card.style.setProperty("--share", w / total);
        card.style.setProperty("--n", count);
        const img = card.querySelector("img");
        img.sizes = narrow.matches ? `${Math.round(w / total * 100)}vw` : `${Math.round(w / total * 1100)}px`;
        if (!img.getAttribute("src")) {
          img.srcset = card.dataset.srcset;
          img.src = card.dataset.src;
        }
      });
      i += count;
    }
  }

  function draw() {
    grid.replaceChildren(...photos.slice(0, shown).map((photo) => cards.get(photo)));
    layout();
    $("more").hidden = shown >= photos.length;
  }

  // the viewer follows whatever order is on screen
  function arrange(mode) {
    photos = [...byDate]; // newest first, as built
    if (mode === "random") {
      for (let i = photos.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [photos[i], photos[j]] = [photos[j], photos[i]];
      }
    }
    draw();
    document.querySelectorAll("[data-sort]").forEach((button) => {
      button.setAttribute("aria-pressed", String(button.dataset.sort === mode));
    });
  }

  function render() {
    byDate.forEach((photo) => cards.set(photo, makeCard(photo)));
    shown = batch();
    $("toolbar").hidden = false;
    arrange("date");
  }

  document.querySelectorAll("[data-sort]").forEach((button) => {
    button.addEventListener("click", () => arrange(button.dataset.sort));
  });
  $("more").addEventListener("click", () => {
    const first = shown;
    shown = Math.min(shown + batch(), photos.length);
    draw();
    grid.children[first]?.querySelector("button").focus({ preventScroll: true });
  });
  narrow.addEventListener("change", layout);

  fetch("photos.json", { cache: "no-cache" })
    .then((response) => response.json())
    .then((data) => {
      byDate = data.photos;
      if (data.portrait) {
        $("portrait").src = data.portrait.small;
        $("portrait").hidden = false;
      }
      if (byDate.length) render();
      else $("empty").hidden = false;
    })
    .catch(() => {
      $("empty").textContent = "The photos couldn't load. Please refresh the page.";
      $("empty").hidden = false;
    });

  /* lightbox
     touch: swipe sideways = next/previous, swipe up = info, swipe down = close,
            tap = hide or show controls, double tap or pinch = zoom
     mouse: click = zoom, drag = pan
     With the info sheet open, a tap on the photo only closes the sheet. */
  const viewer = $("lightbox");
  const stage = $("stage");
  const full = $("full");
  const panel = $("info");
  const sheet = matchMedia("(max-width: 700px)"); // info covers part of the screen
  const TAP_ZOOM = 2.5;
  let index = 0;
  let zoom = 1; // 1 = fitted to the screen

  const motion = (frames, duration = 220) => {
    if (!calm) full.animate(frames, { duration, easing: "cubic-bezier(.2, .7, .3, 1)" });
  };

  // fitted size never exceeds the photo's real pixel size
  function fitScale() {
    const photo = photos[index];
    const room = panel.hidden ? 16 : 56; // leave space for the mat while info is open
    return Math.min((stage.clientWidth - room) / photo.width, (stage.clientHeight - room) / photo.height, 1);
  }
  const maxZoom = () => Math.max(1, 1 / fitScale()); // up to 100% of the original

  function size() {
    if (!viewer.open) return;
    const photo = photos[index];
    zoom = Math.min(zoom, maxZoom());
    const scale = fitScale() * zoom;
    full.style.width = `${photo.width * scale}px`;
    full.style.height = `${photo.height * scale}px`;
    stage.classList.toggle("zoomed", zoom > 1);
    stage.classList.toggle("framed", !panel.hidden && zoom === 1);
    $("zoom-out").disabled = zoom <= 1;
    $("zoom-in").disabled = zoom >= maxZoom() - 0.001;
  }

  // swap in a sharper file once it is decoded, never a softer one
  function upgrade(photo, url) {
    const image = new Image();
    image.src = url;
    return image.decode().then(() => {
      if (photos[index] === photo && full.getAttribute("src") !== photo.src) full.src = url;
    }).catch(() => {});
  }

  // zoom while keeping the point under (x, y) where it is
  function zoomTo(value, x, y, smooth) {
    if (x === undefined) {
      const box = stage.getBoundingClientRect();
      x = box.left + box.width / 2;
      y = box.top + box.height / 2;
    }
    const before = full.getBoundingClientRect();
    const fx = (x - before.left) / before.width;
    const fy = (y - before.top) / before.height;
    zoom = Math.max(1, Math.min(value, maxZoom()));
    size();
    const resized = full.getBoundingClientRect();
    stage.scrollLeft += resized.left + fx * resized.width - x;
    stage.scrollTop += resized.top + fy * resized.height - y;
    if (smooth) {
      const after = full.getBoundingClientRect();
      motion([
        { transformOrigin: "0 0", transform: `translate(${before.left - after.left}px, ${before.top - after.top}px) scale(${before.width / after.width})` },
        { transformOrigin: "0 0", transform: "none" },
      ], 260);
    }
    if (zoom > 1) upgrade(photos[index], photos[index].src);
  }
  const toggleZoom = (x, y) => zoomTo(zoom > 1 ? 1 : TAP_ZOOM, x, y, true);

  // the label beside the photo; anything the file doesn't record is simply left out
  function writePlacard(photo) {
    const { details } = photo;
    const fill = (id, text) => {
      $(id).textContent = text;
      $(id).hidden = !text;
    };
    const [date = "", time = ""] = (details.Taken || "").split(", ");
    fill("info-title", photo.caption);
    fill("info-date", date);
    fill("info-shot", [time, details.Camera && `Shot on ${details.Camera}`].filter(Boolean).join(" · "));

    const exposure = [
      details.Aperture?.replace("f/", "ƒ/"),
      details["Shutter speed"],
      details.ISO && `ISO ${details.ISO}`,
      details["Focal length"],
    ].filter(Boolean);
    $("info-exposure").replaceChildren(...exposure.flatMap((value, i) => [
      i ? " · " : "",
      Object.assign(document.createElement("span"), { textContent: value }),
    ]));
    $("info-exposure").hidden = $("info-rule").hidden = !exposure.length;
    fill("info-file", [details.Dimensions, details.Resolution, details["File size"]].filter(Boolean).join(" · "));
  }

  function show(i, direction = 0) {
    index = (i + photos.length) % photos.length;
    const photo = photos[index];
    zoom = 1;
    full.alt = describe(photo);
    full.src = photo.small; // already loaded by the grid, so no stale or stretched frame
    upgrade(photo, photo.large).then(() => {
      // very large files (over 40 MP) wait until you zoom, so phones don't choke
      if (photos[index] === photo && photo.width * photo.height <= 40e6) upgrade(photo, photo.src);
    });
    [index - 1, index + 1].forEach((n) => { // have the neighbours ready
      new Image().src = photos[(n + photos.length) % photos.length].large;
    });
    $("counter").textContent = `${index + 1} of ${photos.length}`;
    $("caption").textContent = [photo.caption, photo.phone].filter(Boolean).join(" · ");
    $("download").href = photo.src;
    $("download").download = photo.name;
    writePlacard(photo);
    panel.scrollTop = 0;
    size();
    stage.scrollTo(0, 0);
    if (direction) motion([{ opacity: 0, transform: `translateX(${direction * 48}px)` }, { opacity: 1, transform: "none" }]);
  }

  function setInfo(open) {
    if (open && zoom > 1) zoomTo(1);
    const changed = panel.hidden === open;
    const before = viewer.open && full.getBoundingClientRect();
    panel.hidden = !open;
    $("info-toggle").setAttribute("aria-expanded", String(open));
    size();
    if (!changed || !before) return;
    const after = full.getBoundingClientRect(); // glide the photo into (or out of) its frame
    motion([
      { transformOrigin: "0 0", transform: `translate(${before.left - after.left}px, ${before.top - after.top}px) scale(${before.width / after.width})` },
      { transformOrigin: "0 0", transform: "none" },
    ], 420);
  }

  // on a phone, pulling the placard down puts it away
  let pull = null;
  panel.addEventListener("touchstart", (event) => {
    pull = sheet.matches && event.touches.length === 1 && panel.scrollTop <= 0 ? event.touches[0].clientY : null;
  }, { passive: true });
  panel.addEventListener("touchend", (event) => {
    if (pull !== null && event.changedTouches[0].clientY - pull > 60) setInfo(false);
    pull = null;
  });

  // browsers ignore the download attribute for a file on another site, so fetch it first
  const download = $("download");
  download.addEventListener("click", (event) => {
    if (download.origin === location.origin) return;
    event.preventDefault();
    if (download.hasAttribute("aria-busy")) return;
    const { href, download: name } = download; // the viewer may move on while this loads
    download.setAttribute("aria-busy", "true");
    fetch(href)
      .then((response) => {
        if (!response.ok) throw new Error(response.status);
        return response.blob();
      })
      .then((blob) => {
        const url = URL.createObjectURL(blob);
        Object.assign(document.createElement("a"), { href: url, download: name }).click();
        setTimeout(() => URL.revokeObjectURL(url), 60000);
      })
      .catch(() => { $("counter").textContent = "Download failed"; })
      .finally(() => download.removeAttribute("aria-busy"));
  });

  const showControls = () => viewer.classList.remove("immersive");

  function openViewer(i) {
    setInfo(false);
    showControls();
    viewer.showModal();
    document.body.classList.add("locked");
    // an extra history entry, so the phone's Back button closes the photo, not the site
    history.pushState({ viewer: true }, "");
    show(i);
    stage.focus();
  }

  if (history.state?.viewer) history.replaceState(null, ""); // left over from a reload
  addEventListener("popstate", () => { if (viewer.open) viewer.close(); });
  viewer.addEventListener("close", () => {
    document.body.classList.remove("locked");
    clearTimeout(tapTimer);
    if (history.state?.viewer) history.back();
  });
  viewer.addEventListener("cancel", (event) => { // Esc or Back closes the info first
    if (panel.hidden) return;
    event.preventDefault();
    setInfo(false);
  });

  $("close").addEventListener("click", () => viewer.close());
  $("prev").addEventListener("click", () => show(index - 1, -1));
  $("next").addEventListener("click", () => show(index + 1, 1));
  $("zoom-in").addEventListener("click", () => zoomTo(zoom * 1.6, undefined, undefined, true));
  $("zoom-out").addEventListener("click", () => zoomTo(zoom / 1.6, undefined, undefined, true));
  $("info-toggle").addEventListener("click", () => setInfo(panel.hidden));
  new ResizeObserver(size).observe(stage);

  // on document: focus can fall to <body> when a focused button becomes disabled
  document.addEventListener("keydown", (event) => {
    if (!viewer.open || event.ctrlKey || event.metaKey || event.altKey) return;
    showControls();
    if (event.key === "+" || event.key === "=") zoomTo(zoom * 1.6, undefined, undefined, true);
    else if (event.key === "-") zoomTo(zoom / 1.6, undefined, undefined, true);
    else if (zoom > 1) return; // arrow keys pan a zoomed photo
    else if (event.key === "ArrowLeft") show(index - 1, -1);
    else if (event.key === "ArrowRight") show(index + 1, 1);
  });

  /* gestures */
  let start = null;
  let tapTimer = 0;
  let lastTap = { time: 0, x: 0, y: 0 };
  let ignoreTapsUntil = 0;
  let pinch = null;

  function settle() { // put a dragged photo back
    const from = full.style.translate;
    full.style.translate = "";
    full.style.opacity = "";
    if (from) motion([{ translate: from }, { translate: "0px 0px" }]);
  }

  function tap(event) {
    const now = performance.now();
    if (now < ignoreTapsUntil) return;
    const touch = event.pointerType !== "mouse";
    if (!panel.hidden && (touch || sheet.matches)) {
      setInfo(false);
      ignoreTapsUntil = now + 350; // a double tap must not go on to zoom
      return;
    }
    const { clientX: x, clientY: y } = event;
    if (!touch) {
      if (event.target === full) toggleZoom(x, y);
      return;
    }
    clearTimeout(tapTimer);
    if (now - lastTap.time < 300 && Math.hypot(x - lastTap.x, y - lastTap.y) < 40) {
      lastTap.time = 0;
      toggleZoom(x, y);
    } else {
      lastTap = { time: now, x, y };
      tapTimer = setTimeout(() => viewer.classList.toggle("immersive"), 300);
    }
  }

  stage.addEventListener("pointerdown", (event) => {
    if (!event.isPrimary) { start = null; settle(); return; } // a second finger: pinching
    if (event.button !== 0) return;
    start = { x: event.clientX, y: event.clientY, time: performance.now(), left: stage.scrollLeft, top: stage.scrollTop, axis: "" };
  });

  stage.addEventListener("pointermove", (event) => {
    if (!start) return;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    if (!start.axis && Math.hypot(dx, dy) > 10) start.axis = Math.abs(dx) > Math.abs(dy) ? "x" : "y";
    if (!start.axis) return;
    if (event.pointerType === "mouse") {
      if (zoom > 1) {
        stage.scrollLeft = start.left - dx;
        stage.scrollTop = start.top - dy;
      }
    } else if (zoom === 1) { // the photo follows the finger
      full.style.translate = start.axis === "x" ? `${dx}px 0px` : `0px ${Math.max(dy, -48)}px`;
      full.style.opacity = start.axis === "y" && dy > 0 ? String(Math.max(0.35, 1 - dy / 400)) : "";
    }
  });

  stage.addEventListener("pointerup", (event) => {
    if (!start) return;
    const { x, y, axis, time } = start;
    start = null;
    if (!axis) return tap(event);
    if (event.pointerType === "mouse" || zoom > 1) return;
    const dx = event.clientX - x;
    const dy = event.clientY - y;
    const quick = performance.now() - time < 250;
    if (axis === "x" && Math.abs(dx) > (quick ? 30 : 72)) {
      full.style.translate = "";
      show(index + (dx < 0 ? 1 : -1), dx < 0 ? 1 : -1);
      return;
    }
    settle();
    if (axis === "y" && dy > 90) {
      if (panel.hidden) viewer.close();
      else setInfo(false);
    } else if (axis === "y" && dy < -60) setInfo(true);
  });

  stage.addEventListener("pointercancel", () => { start = null; settle(); });
  full.addEventListener("dragstart", (event) => event.preventDefault());

  const spread = ([a, b]) => Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);

  stage.addEventListener("touchstart", (event) => {
    if (event.touches.length !== 2) return;
    clearTimeout(tapTimer);
    start = null;
    settle();
    if (!panel.hidden && sheet.matches) setInfo(false);
    pinch = { distance: spread(event.touches), zoom };
  }, { passive: true });

  stage.addEventListener("touchmove", (event) => {
    if (!pinch || event.touches.length !== 2) return;
    event.preventDefault();
    const [a, b] = event.touches;
    zoomTo(pinch.zoom * spread(event.touches) / pinch.distance, (a.clientX + b.clientX) / 2, (a.clientY + b.clientY) / 2);
  }, { passive: false });

  ["touchend", "touchcancel"].forEach((name) => stage.addEventListener(name, (event) => {
    if (event.touches.length < 2) pinch = null;
  }));
})();

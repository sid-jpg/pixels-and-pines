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

  /* social links and contact form */
  (site.social || []).forEach(({ label, url }) => {
    const link = Object.assign(document.createElement("a"), { textContent: label, href: url, rel: "me noopener" });
    const item = document.createElement("li");
    item.append(link);
    $("social").append(item);
  });

  $("contact-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = event.target;
    const status = $("form-status");
    if (!site.formEndpoint) {
      status.textContent = "The contact form isn't set up yet, so nothing was sent.";
      return;
    }
    status.textContent = "Sending…";
    try {
      const response = await fetch(site.formEndpoint, { method: "POST", body: new FormData(form), headers: { Accept: "application/json" } });
      if (!response.ok) throw new Error(response.status);
      form.reset();
      status.textContent = "Thank you. Your message is on its way.";
    } catch {
      status.textContent = "Sorry, that didn't send. Please try again later.";
    }
  });

  /* gallery */
  const grid = $("grid");
  let photos = [];
  const describe = (photo) => photo.caption ||
    (photo.details.Taken ? `Photograph taken ${photo.details.Taken}` : "Untitled photograph");

  function layout() {
    const gap = parseFloat(getComputedStyle(grid).columnGap) || 0;
    [...grid.children].forEach((card, i) => {
      const photo = photos[i];
      const height = card.clientWidth * photo.height / photo.width + (photo.caption ? 40 : 0);
      card.style.gridRowEnd = `span ${Math.ceil((height + gap) / 8)}`;
    });
  }

  function render() {
    photos.forEach((photo, i) => {
      const card = document.createElement("li");
      card.className = "card";
      const button = Object.assign(document.createElement("button"), { type: "button" });
      const frame = document.createElement("span");
      frame.className = "frame";
      const img = document.createElement("img");
      Object.assign(img, {
        loading: "lazy",
        decoding: "async",
        width: photo.width,
        height: photo.height,
        sizes: "(max-width: 700px) 100vw, (max-width: 1100px) 50vw, 400px",
        srcset: photo.srcset,
        src: photo.small,
        alt: describe(photo),
      });
      frame.append(img);
      button.append(frame);
      if (photo.caption) {
        const label = document.createElement("span");
        label.className = "label";
        label.textContent = photo.caption;
        button.append(label);
      }
      button.addEventListener("click", () => openViewer(i));
      card.append(button);
      grid.append(card);
    });
    layout();
    new ResizeObserver(layout).observe(grid);
  }

  fetch("photos.json", { cache: "no-cache" })
    .then((response) => response.json())
    .then((data) => {
      photos = data.photos;
      if (data.hero) {
        const hero = $("hero-image");
        hero.src = data.hero.large;
        hero.srcset = `${data.hero.srcset}, ${data.hero.src} ${data.hero.width}w`;
        hero.sizes = "100vw";
        hero.hidden = false;
      }
      if (data.portrait) {
        $("portrait").src = data.portrait.small;
        $("portrait").hidden = false;
      }
      if (photos.length) render();
      else $("empty").hidden = false;
    })
    .catch(() => {
      $("empty").textContent = "The photos couldn't load. Please refresh the page.";
      $("empty").hidden = false;
    });

  /* lightbox */
  const viewer = $("lightbox");
  const stage = $("stage");
  const full = $("full");
  let index = 0;
  let zoom = 1; // 1 = fitted to the screen

  // fitted size never exceeds the photo's real pixel size
  function fitScale() {
    const photo = photos[index];
    return Math.min((stage.clientWidth - 16) / photo.width, (stage.clientHeight - 16) / photo.height, 1);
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
    $("zoom-out").disabled = zoom <= 1;
    $("zoom-in").disabled = zoom >= maxZoom() - 0.001;
  }

  function setZoom(value) {
    zoom = Math.max(1, Math.min(value, maxZoom()));
    size();
    stage.scrollLeft = (stage.scrollWidth - stage.clientWidth) / 2;
    stage.scrollTop = (stage.scrollHeight - stage.clientHeight) / 2;
  }

  function show(i) {
    index = (i + photos.length) % photos.length;
    const photo = photos[index];
    zoom = 1;
    full.alt = describe(photo);
    full.src = photo.large; // quick preview first, then the untouched original
    const original = new Image();
    original.onload = () => { if (photos[index] === photo) full.src = photo.src; };
    original.src = photo.src;
    $("counter").textContent = `${index + 1} of ${photos.length}`;
    $("caption").textContent = photo.caption;
    $("download").href = photo.src;
    $("download").download = photo.name;
    $("info-title").textContent = photo.caption || "Photo details";
    $("info-list").replaceChildren(...Object.entries(photo.details).flatMap(([key, value]) => [
      Object.assign(document.createElement("dt"), { textContent: key }),
      Object.assign(document.createElement("dd"), { textContent: value }),
    ]));
    size();
  }

  function openViewer(i) {
    viewer.showModal();
    document.body.classList.add("locked");
    show(i);
    stage.focus();
  }

  viewer.addEventListener("close", () => document.body.classList.remove("locked"));
  $("close").addEventListener("click", () => viewer.close());
  $("prev").addEventListener("click", () => show(index - 1));
  $("next").addEventListener("click", () => show(index + 1));
  $("zoom-in").addEventListener("click", () => setZoom(zoom * 1.6));
  $("zoom-out").addEventListener("click", () => setZoom(zoom / 1.6));
  $("info-toggle").addEventListener("click", () => {
    const panel = $("info");
    panel.hidden = !panel.hidden;
    $("info-toggle").setAttribute("aria-expanded", String(!panel.hidden));
    size();
  });
  new ResizeObserver(size).observe(stage);

  // on document: focus can fall to <body> when a focused button becomes disabled
  document.addEventListener("keydown", (event) => {
    if (!viewer.open || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key === "+"|| event.key === "=") setZoom(zoom * 1.6);
    else if (event.key === "-") setZoom(zoom / 1.6);
    else if (zoom > 1) return; // arrow keys pan a zoomed photo
    else if (event.key === "ArrowLeft") show(index - 1);
    else if (event.key === "ArrowRight") show(index + 1);
  });

  /* click to zoom, drag to pan, swipe to move on */
  let start = null;
  stage.addEventListener("pointerdown", (event) => {
    start = { x: event.clientX, y: event.clientY, left: stage.scrollLeft, top: stage.scrollTop, moved: false };
  });
  stage.addEventListener("pointermove", (event) => {
    if (!start) return;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    if (Math.hypot(dx, dy) > 8) start.moved = true;
    if (zoom > 1 && event.pointerType === "mouse") {
      stage.scrollLeft = start.left - dx;
      stage.scrollTop = start.top - dy;
    }
  });
  stage.addEventListener("pointerup", (event) => {
    if (!start) return;
    const dx = event.clientX - start.x;
    if (zoom === 1 && event.pointerType !== "mouse" && Math.abs(dx) > 48) show(index + (dx < 0 ? 1 : -1));
    else if (!start.moved && event.target === full) setZoom(zoom > 1 ? 1 : maxZoom());
    start = null;
  });
  stage.addEventListener("pointercancel", () => { start = null; });
  full.addEventListener("dragstart", (event) => event.preventDefault());
})();

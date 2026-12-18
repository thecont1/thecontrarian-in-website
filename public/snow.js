(() => {
  class PixelDust {
    constructor() {
      this.storageKey = "pixel_storm_enabled";
      this.expiryKey = "pixel_storm_expires_at";
      this.duration = 5 * 60 * 1000;
      this.enabled = true;
      this.expiresAt = Date.now() + this.duration;
      this.expiryTimeout = 0;
      this.raf = 0;
      this.lastFrameAt = 0;
      this.focused = document.hasFocus();
      this.navigating = false;
      this.suspended = false;
      this.particles = [];
      this.colors = [[225, 77, 52], [83, 157, 100], [58, 103, 184], [112, 169, 105]];
      this.windTime = Math.random() * 20;
      this.wind = 0;
      this.motionQuery = matchMedia("(prefers-reduced-motion: reduce)");
      this.events = new AbortController();
      this.bodyObserver = new MutationObserver(() => this.applyState());
      this.loadState();
      this.saveState();
      this.bindEvents();
      this.init();
    }

    loadState() {
      try {
        this.enabled = sessionStorage.getItem(this.storageKey) !== "false";
        const savedExpiry = Number(sessionStorage.getItem(this.expiryKey));
        this.expiresAt = Number.isFinite(savedExpiry) && savedExpiry > 0 ? savedExpiry : Date.now() + this.duration;
      } catch (error) {
        console.warn("Pixel storm: could not read session preference", error);
      }
    }

    get mobile() {
      return innerWidth <= 768;
    }

    init() {
      this.pause();
      clearTimeout(this.resizeTimeout);
      this.bodyObserver.disconnect();
      this.navigating = false;
      this.canvas = document.getElementById("snow-canvas");
      this.toggleBtn = document.getElementById("toggle-snow");
      this.ctx = this.canvas?.getContext("2d", { alpha: true }) ?? null;
      this.bodyObserver.observe(document.body, { attributes: true, attributeFilter: ["class"] });
      if (this.canvas && this.ctx) {
        this.canvas.style.display = "none";
        this.canvas.pixelDustInstance = this;
        this.resize();
      }
      this.applyState();
    }

    bindEvents() {
      const options = { signal: this.events.signal };
      window.addEventListener("resize", () => {
        clearTimeout(this.resizeTimeout);
        this.resizeTimeout = setTimeout(() => {
          if (this.canvas && this.ctx) this.resize();
          this.applyState();
        }, 150);
      }, options);
      window.addEventListener("pagehide", () => {
        this.suspended = true;
        this.pause();
        clearTimeout(this.expiryTimeout);
        this.expiryTimeout = 0;
      }, options);
      window.addEventListener("pageshow", (event) => {
        if (!event.persisted) return;
        this.suspended = false;
        this.loadState();
        this.focused = document.hasFocus();
        this.applyState();
      }, options);
      document.addEventListener("visibilitychange", () => this.applyState(), options);
      window.addEventListener("blur", () => {
        this.focused = false;
        this.applyState();
      }, options);
      window.addEventListener("focus", () => {
        this.focused = true;
        this.applyState();
      }, options);
      this.motionQuery.addEventListener("change", () => this.applyState(), options);
      document.addEventListener("click", (event) => {
        if (event.target instanceof Element && event.target.closest("#toggle-snow")) this.toggle();
      }, options);
      document.addEventListener("astro:before-swap", () => {
        this.navigating = true;
        this.pause();
        this.bodyObserver.disconnect();
      }, options);
      document.addEventListener("astro:page-load", () => this.init(), options);
    }

    canAnimate() {
      return this.canvas?.isConnected && this.ctx && !this.navigating && !this.suspended &&
        this.focused && !document.hidden && !this.motionQuery.matches &&
        !document.body.matches(".text-only, .screen-mode, .screen-mode-exiting");
    }

    getParticleCount() {
      return Math.max(12, Math.min(360, Math.round(innerWidth * innerHeight / 10000)));
    }

    spawnParticle(randomY = false) {
      const sizes = this.mobile ? [4, 4, 6, 8] : [4, 4, 8, 12];
      const size = sizes[Math.floor(Math.random() * sizes.length)];
      const color = this.colors[Math.floor(Math.random() * this.colors.length)];
      const sensorTile = Math.random() < 0.25;
      const tileSize = sensorTile ? Math.max(2, Math.round(size * 0.6)) : size;
      const step = size - tileSize;
      const tiles = sensorTile ? [
        { x: 0, y: 0, color: this.colors[0] },
        { x: step, y: 0, color: this.colors[1] },
        { x: 0, y: step, color: this.colors[3] },
        { x: step, y: step, color: this.colors[2] },
      ] : [{ x: 0, y: 0, color }];
      return {
        x: Math.random() * this.width,
        y: randomY ? Math.random() * this.height : -size,
        size,
        speed: 38 + Math.random() * 52,
        windFactor: 0.75 + size / 20,
        phase: Math.random() * Math.PI * 2,
        opacity: 0.55 + Math.random() * 0.3,
        color,
        sensorTile,
        tileSize,
        tiles,
      };
    }

    createParticles() {
      this.particles = Array.from({ length: this.getParticleCount() }, () => this.spawnParticle(true));
    }

    resize() {
      this.width = innerWidth;
      this.height = innerHeight;
      const dpr = Math.min(devicePixelRatio || 1, 2);
      this.canvas.width = Math.round(this.width * dpr);
      this.canvas.height = Math.round(this.height * dpr);
      this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      this.ctx.imageSmoothingEnabled = false;
      this.createParticles();
    }

    scheduleDraw() {
      if (this.raf || !this.enabled || !this.canAnimate()) return;
      this.raf = requestAnimationFrame((now) => {
        this.raf = 0;
        this.draw(now);
      });
    }

    draw(now) {
      if (this.enabled && Date.now() >= this.expiresAt) {
        this.applyState();
        return;
      }
      if (!this.enabled || !this.canAnimate()) return;
      const elapsed = this.lastFrameAt ? Math.min(now - this.lastFrameAt, 50) : 0;
      this.lastFrameAt = now;
      const seconds = elapsed / 1000;
      this.windTime += seconds;
      const gust = Math.pow(Math.max(0, Math.sin(this.windTime * 0.7)), 4);
      this.wind = 30 + Math.sin(this.windTime * 0.35) * 65 +
        Math.sin(this.windTime * 0.93) * 30 + gust * 100;
      this.ctx.clearRect(0, 0, this.width, this.height);
      this.ctx.globalCompositeOperation = "lighter";
      for (const particle of this.particles) {
        const flutter = Math.sin(this.windTime * 1.2 + particle.phase) * 8;
        particle.x += (this.wind * particle.windFactor + flutter) * seconds;
        particle.y += (particle.speed + flutter) * seconds;
        if (particle.y > this.height + particle.size) {
          Object.assign(particle, this.spawnParticle());
        }
        if (particle.x > this.width + particle.size) particle.x = -particle.size;
        if (particle.x < -particle.size) particle.x = this.width + particle.size;
        for (const tile of particle.tiles) {
          const [r, g, b] = tile.color;
          this.ctx.fillStyle = `rgba(${r}, ${g}, ${b}, ${particle.opacity})`;
          this.ctx.fillRect(Math.round(particle.x) + tile.x, Math.round(particle.y) + tile.y,
            particle.tileSize, particle.tileSize);
        }
      }
      this.ctx.globalCompositeOperation = "source-over";
      this.scheduleDraw();
    }

    toggle() {
      if (!this.canvas || this.motionQuery.matches) return;
      this.enabled = !this.enabled;
      if (this.enabled) this.expiresAt = Date.now() + this.duration;
      clearTimeout(this.expiryTimeout);
      this.expiryTimeout = 0;
      this.saveState();
      this.applyState();
    }

    saveState() {
      try {
        sessionStorage.setItem(this.storageKey, String(this.enabled));
        sessionStorage.setItem(this.expiryKey, String(this.expiresAt));
      } catch (error) {
        console.warn("Pixel storm: could not save session preference", error);
      }
    }

    applyState() {
      if (this.suspended) return;
      if (this.enabled && Date.now() >= this.expiresAt) {
        this.enabled = false;
        this.saveState();
      }
      if (this.enabled && !this.expiryTimeout) {
        this.expiryTimeout = setTimeout(() => {
          this.expiryTimeout = 0;
          this.applyState();
        }, this.expiresAt - Date.now());
      } else if (!this.enabled) {
        clearTimeout(this.expiryTimeout);
        this.expiryTimeout = 0;
      }
      const blocked = !this.canvas || !this.ctx || this.motionQuery.matches;
      if (this.toggleBtn) {
        this.toggleBtn.disabled = blocked;
        this.toggleBtn.setAttribute("aria-pressed", String(this.enabled && !blocked));
        this.toggleBtn.title = this.motionQuery.matches ? "Pixel storm — reduced motion enabled" :
          this.enabled ? "Stop pixel storm" : "Start pixel storm";
      }
      if (!this.canvas || !this.ctx) return;
      if (!this.enabled || !this.canAnimate()) {
        this.pause();
        this.canvas.style.display = "none";
        this.ctx.clearRect(0, 0, this.width, this.height);
      } else {
        this.canvas.style.display = "block";
        this.scheduleDraw();
      }
    }

    pause() {
      if (this.raf) cancelAnimationFrame(this.raf);
      this.raf = 0;
      this.lastFrameAt = 0;
    }

    destroy() {
      this.pause();
      clearTimeout(this.resizeTimeout);
      clearTimeout(this.expiryTimeout);
      this.events.abort();
      this.bodyObserver.disconnect();
      if (this.canvas) this.canvas.style.display = "none";
    }
  }

  window.pixelDustInstance?.destroy();
  window.pixelDustInstance = new PixelDust();
})();

(() => {
  class PixelDust {
    constructor() {
      this.storageKey = "pixel_storm_enabled";
      this.enabled = true;
      this.raf = 0;
      this.lastFrameAt = 0;
      this.focused = document.hasFocus();
      this.navigating = false;
      this.particles = [];
      this.windTime = Math.random() * 20;
      this.wind = 0;
      this.motionQuery = matchMedia("(prefers-reduced-motion: reduce)");
      this.events = new AbortController();
      this.bodyObserver = new MutationObserver(() => this.applyState());
      try {
        this.enabled = sessionStorage.getItem(this.storageKey) !== "false";
      } catch (error) {
        console.warn("Pixel storm: could not read session preference", error);
      }
      this.bindEvents();
      this.init();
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
      return this.canvas?.isConnected && this.ctx && !this.navigating &&
        this.focused && !document.hidden && !this.motionQuery.matches &&
        !document.body.matches(".text-only, .screen-mode, .screen-mode-exiting");
    }

    getParticleCount() {
      return Math.max(12, Math.min(360, Math.round(innerWidth * innerHeight / 10000)));
    }

    spawnParticle(randomY = false) {
      const sizes = this.mobile ? [4, 4, 6, 8] : [4, 4, 8, 12];
      const size = sizes[Math.floor(Math.random() * sizes.length)];
      const colors = [[255, 0, 0], [0, 255, 0], [0, 0, 255], [0, 255, 0]];
      const color = colors[Math.floor(Math.random() * colors.length)];
      return {
        x: Math.random() * this.width,
        y: randomY ? Math.random() * this.height : -size,
        size,
        speed: 38 + Math.random() * 52,
        windFactor: 0.75 + size / 20,
        phase: Math.random() * Math.PI * 2,
        opacity: 0.65 + Math.random() * 0.25,
        color,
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
        const [r, g, b] = particle.color;
        this.ctx.fillStyle = `rgba(${r}, ${g}, ${b}, ${particle.opacity})`;
        this.ctx.fillRect(Math.round(particle.x), Math.round(particle.y), particle.size, particle.size);
      }
      this.ctx.globalCompositeOperation = "source-over";
      this.scheduleDraw();
    }

    toggle() {
      if (!this.canvas || this.motionQuery.matches) return;
      this.enabled = !this.enabled;
      try {
        sessionStorage.setItem(this.storageKey, String(this.enabled));
      } catch (error) {
        console.warn("Pixel storm: could not save session preference", error);
      }
      this.applyState();
    }

    applyState() {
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
      this.events.abort();
      this.bodyObserver.disconnect();
      if (this.canvas) this.canvas.style.display = "none";
    }
  }

  window.pixelDustInstance?.destroy();
  window.pixelDustInstance = new PixelDust();
})();

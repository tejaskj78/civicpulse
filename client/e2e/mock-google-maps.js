/*
 * TEST-ONLY stand-in for the Google Maps JavaScript API.
 *
 * It implements just the surface CivicPulse and @googlemaps/markerclusterer
 * use (Map camera + bounds, idle events, OverlayView lifecycle,
 * AdvancedMarkerElement as a positioned DOM node, LatLng/LatLngBounds), using
 * real Web-Mercator maths. It lets the E2E test drive the real UI against the
 * real API, database and Socket.IO without network access to Google.
 * It draws no map tiles and is NOT a substitute for checking on real Google Maps.
 */
(() => {
  const g = (window.google = window.google || {});
  const maps = (g.maps = g.maps || {});
  const TILE = 256;

  const project = (lat, lng, z) => {
    const s = Math.sin((Math.max(-85.0511, Math.min(85.0511, lat)) * Math.PI) / 180);
    const w = TILE * 2 ** z;
    return { x: ((lng + 180) / 360) * w, y: (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * w };
  };
  const unproject = (x, y, z) => {
    const w = TILE * 2 ** z;
    const lng = (x / w) * 360 - 180;
    const n = Math.PI - (2 * Math.PI * y) / w;
    return { lat: (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n))), lng };
  };
  const lit = (p) => (p && typeof p.lat === "function" ? { lat: p.lat(), lng: p.lng() } : { lat: p.lat, lng: p.lng });

  maps.event = {
    addListener(obj, name, fn) {
      obj.__l = obj.__l || {};
      (obj.__l[name] = obj.__l[name] || []).push(fn);
      return { remove: () => (obj.__l[name] = obj.__l[name].filter((f) => f !== fn)) };
    },
    removeListener(h) {
      h && h.remove();
    },
    trigger(obj, name, ...args) {
      ((obj.__l && obj.__l[name]) || []).slice().forEach((f) => f(...args));
    },
    clearInstanceListeners(obj) {
      obj.__l = {};
    },
  };
  class MVC {
    addListener(n, f) {
      return maps.event.addListener(this, n, f);
    }
  }

  class LatLng {
    constructor(a, b) {
      const v = a && typeof a === "object" ? a : { lat: a, lng: b };
      this._a = v.lat;
      this._b = v.lng;
    }
    lat() {
      return this._a;
    }
    lng() {
      return this._b;
    }
    toJSON() {
      return { lat: this._a, lng: this._b };
    }
  }
  class LatLngBounds {
    constructor(sw, ne) {
      this.s = Infinity;
      this.w = Infinity;
      this.n = -Infinity;
      this.e = -Infinity;
      if (sw) this.extend(sw);
      if (ne) this.extend(ne);
    }
    extend(p) {
      const { lat, lng } = lit(p);
      this.s = Math.min(this.s, lat);
      this.n = Math.max(this.n, lat);
      this.w = Math.min(this.w, lng);
      this.e = Math.max(this.e, lng);
      return this;
    }
    getNorthEast() {
      return new LatLng(this.n, this.e);
    }
    getSouthWest() {
      return new LatLng(this.s, this.w);
    }
    getCenter() {
      return new LatLng((this.n + this.s) / 2, (this.e + this.w) / 2);
    }
    toSpan() {
      return new LatLng(this.n - this.s, this.e - this.w);
    }
    contains(p) {
      const { lat, lng } = lit(p);
      return lat >= this.s && lat <= this.n && lng >= this.w && lng <= this.e;
    }
    isEmpty() {
      return this.s > this.n;
    }
  }

  class Map extends MVC {
    constructor(div, opts) {
      super();
      this.div = div;
      this.center = lit(opts.center);
      this.zoom = opts.zoom;
      this.opts = opts;
      this.mapTypeId = "roadmap";
      this.markers = new Set();
      div.style.overflow = "hidden";
      div.style.background = "repeating-linear-gradient(45deg,#121826,#121826 20px,#141b2b 20px,#141b2b 40px)";
      window.__mockMap = this;
      this._changed();
    }
    getDiv() {
      return this.div;
    }
    getCenter() {
      return new LatLng(this.center);
    }
    getZoom() {
      return this.zoom;
    }
    getProjection() {
      return { mock: true };
    }
    getMapTypeId() {
      return this.mapTypeId;
    }
    setMapTypeId(t) {
      this.mapTypeId = t;
    }
    setZoom(z) {
      this.zoom = z;
      this._changed();
    }
    setCenter(c) {
      this.center = lit(c);
      this._changed();
    }
    panTo(c) {
      this.setCenter(c);
    }
    moveCamera({ center, zoom }) {
      if (center) this.center = lit(center);
      if (zoom !== undefined) this.zoom = zoom;
      this._changed();
    }
    fitBounds(b) {
      const sw = b.getSouthWest();
      const ne = b.getNorthEast();
      this.center = { lat: (sw.lat() + ne.lat()) / 2, lng: (sw.lng() + ne.lng()) / 2 };
      const w = Math.max(1, this.div.clientWidth - 128);
      const h = Math.max(1, this.div.clientHeight - 128);
      let z = 21;
      while (z > 2) {
        const a = project(ne.lat(), ne.lng(), z);
        const c = project(sw.lat(), sw.lng(), z);
        if (Math.abs(a.x - c.x) <= w && Math.abs(a.y - c.y) <= h) break;
        z--;
      }
      this.zoom = z;
      this._changed();
    }
    getBounds() {
      const c = project(this.center.lat, this.center.lng, this.zoom);
      const w = this.div.clientWidth || 1024;
      const h = this.div.clientHeight || 768;
      const nw = unproject(c.x - w / 2, c.y - h / 2, this.zoom);
      const se = unproject(c.x + w / 2, c.y + h / 2, this.zoom);
      return new LatLngBounds({ lat: se.lat, lng: nw.lng }, { lat: nw.lat, lng: se.lng });
    }
    toPixel(lat, lng) {
      const c = project(this.center.lat, this.center.lng, this.zoom);
      const p = project(lat, lng, this.zoom);
      return { x: p.x - c.x + this.div.clientWidth / 2, y: p.y - c.y + this.div.clientHeight / 2 };
    }
    _changed() {
      this.markers.forEach((m) => m._place());
      clearTimeout(this._t);
      this._t = setTimeout(() => maps.event.trigger(this, "idle"), 40);
    }
  }

  // Function-style (enumerable prototype) like the real API: markerclusterer
  // copies OverlayView's prototype members with for…in.
  function OverlayView() {}
  Object.assign(OverlayView.prototype, {
    addListener(n, f) {
      return maps.event.addListener(this, n, f);
    },
    setMap(m) {
      if (this._map && this.onRemove) this.onRemove();
      this._map = m;
      if (m) {
        this.onAdd && this.onAdd();
        this.draw && this.draw();
      }
    },
    getMap() {
      return this._map;
    },
    getProjection() {
      return { fromLatLngToDivPixel: () => ({ x: 0, y: 0 }), fromDivPixelToLatLng: () => new LatLng(0, 0) };
    },
    getPanes() {
      return {};
    },
  });

  class AdvancedMarkerElement extends HTMLElement {
    constructor(opts = {}) {
      super();
      this._map = null;
      this.style.position = "absolute";
      this.style.transform = "translate(-50%, -100%)";
      this.addEventListener("click", () => {
        if (this.gmpClickable) this.dispatchEvent(new Event("gmp-click"));
      });
      Object.assign(this, { gmpClickable: false }, opts);
    }
    set position(p) {
      this._pos = p ? lit(p) : null;
      this._place();
    }
    get position() {
      return this._pos;
    }
    set content(el) {
      this.replaceChildren(el);
    }
    get content() {
      return this.firstElementChild;
    }
    set zIndex(z) {
      this.style.zIndex = String(z);
    }
    get zIndex() {
      return Number(this.style.zIndex);
    }
    set title(t) {
      this.setAttribute("aria-label", t);
      this.setAttribute("title", t);
    }
    get title() {
      return this.getAttribute("title");
    }
    set map(m) {
      if (this._map === m) return;
      if (this._map) {
        this._map.markers.delete(this);
        this.remove();
      }
      this._map = m || null;
      if (m) {
        m.markers.add(this);
        m.div.appendChild(this);
        this._place();
      }
    }
    get map() {
      return this._map;
    }
    addListener(name, fn) {
      this.addEventListener(name, fn);
      return { remove: () => this.removeEventListener(name, fn) };
    }
    _place() {
      if (!this._map || !this._pos) return;
      const { x, y } = this._map.toPixel(this._pos.lat, this._pos.lng);
      this.style.left = `${x}px`;
      this.style.top = `${y}px`;
    }
  }
  customElements.define("gmp-advanced-marker", AdvancedMarkerElement);

  class Marker {}
  Marker.MAX_ZINDEX = 1000000;
  Object.assign(maps, {
    Map,
    OverlayView,
    LatLng,
    LatLngBounds,
    Marker,
    Point: class {},
    Size: class {},
    marker: { AdvancedMarkerElement },
  });

  const libs = {
    maps: { Map, OverlayView },
    marker: { AdvancedMarkerElement },
    core: { LatLng, LatLngBounds, event: maps.event },
  };
  maps.importLibrary = (name) => (libs[name] ? Promise.resolve(libs[name]) : Promise.reject(new Error(`mock: library "${name}" not available`)));
  if (typeof maps.__ib__ === "function") maps.__ib__();
})();

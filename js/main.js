/**
 * CRAYDL - minimal JS for mobile nav and UX
 * Edit or remove as needed.
 */
(function () {
  function closeNavDropdowns() {
    document.querySelectorAll('.nav-dropdown.is-open').forEach(function (d) {
      d.classList.remove('is-open');
      var t = d.querySelector('.nav-dropdown__trigger');
      if (t) t.setAttribute('aria-expanded', 'false');
    });
  }

  var navToggle = document.querySelector('.nav-toggle');
  var navMain = document.querySelector('#nav-main');
  if (navToggle && navMain) {
    navToggle.addEventListener('click', function () {
      var open = navMain.classList.toggle('is-open');
      navToggle.setAttribute('aria-expanded', open);
      navToggle.textContent = open ? '✕' : '☰';
      if (!open) closeNavDropdowns();
    });
  }

  document.querySelectorAll('.nav-dropdown__trigger').forEach(function (trigger) {
    var dropdown = trigger.closest('.nav-dropdown');
    if (!dropdown) return;
    trigger.addEventListener('click', function (e) {
      e.stopPropagation();
      if (!window.matchMedia('(max-width: 768px)').matches) return;
      e.preventDefault();
      var willOpen = !dropdown.classList.contains('is-open');
      closeNavDropdowns();
      if (willOpen) {
        dropdown.classList.add('is-open');
        trigger.setAttribute('aria-expanded', 'true');
      }
    });
  });

  document.addEventListener('click', function (e) {
    if (e.target.closest('.nav-dropdown')) return;
    closeNavDropdowns();
  });

  var lightboxDismissSelector = '[data-lightbox-dismiss]';

  function wireImageLightbox(lightboxEl, triggerEl) {
    if (!lightboxEl || !triggerEl) return function () { return false; };

    function openLightbox() {
      lightboxEl.hidden = false;
      lightboxEl.removeAttribute('aria-hidden');
      document.body.style.overflow = 'hidden';
      var closeBtn = lightboxEl.querySelector('.image-lightbox__close');
      if (closeBtn) closeBtn.focus();
    }

    function closeLightbox() {
      if (lightboxEl.hidden) return false;
      lightboxEl.hidden = true;
      lightboxEl.setAttribute('aria-hidden', 'true');
      document.body.style.overflow = '';
      triggerEl.focus();
      return true;
    }

    triggerEl.addEventListener('click', openLightbox);
    lightboxEl.addEventListener('click', function (e) {
      if (e.target.closest(lightboxDismissSelector)) closeLightbox();
    });

    return closeLightbox;
  }

  var timelineLightbox = document.getElementById('timeline-lightbox');
  var timelineZoomTrigger = document.querySelector('.plan-roadmap__zoom');
  var heroLightbox = document.getElementById('hero-lightbox');
  var heroZoomTrigger = document.querySelector('.hero__zoom');
  var developersLightbox1 = document.getElementById('developers-lightbox-1');
  var developersTrigger1 = document.getElementById('developers-lightbox-trigger-1');
  var developersLightbox2 = document.getElementById('developers-lightbox-2');
  var developersTrigger2 = document.getElementById('developers-lightbox-trigger-2');
  var developersVideoLightbox = document.getElementById('developers-video-lightbox');
  var developersVideoTitle = document.getElementById('developers-video-lightbox-title');
  var developersVideoPlayer = document.getElementById('developers-video-lightbox-player');
  var lastDevelopersVideoTrigger = null;
  var developersPlaylistUrls = null;
  var developersPlaylistFallbackUrls = null;
  var developersPlaylistIndex = 0;
  var developersPlaylistBaseTitle = null;
  var developersPlaylistLoop = false;

  function setDevelopersVideoHeading(baseTitle, index, total) {
    if (!developersVideoTitle) return;
    var base = baseTitle || 'Video';
    if (total > 1) {
      developersVideoTitle.textContent = base + ' (' + (index + 1) + ' of ' + total + ')';
    } else {
      developersVideoTitle.textContent = base;
    }
  }

  function onDevelopersVideoEnded() {
    if (!developersPlaylistUrls || !developersVideoPlayer) return;
    developersPlaylistIndex += 1;
    if (developersPlaylistIndex < developersPlaylistUrls.length) {
      var pu = developersPlaylistUrls[developersPlaylistIndex];
      var fu = developersPlaylistFallbackUrls && developersPlaylistFallbackUrls[developersPlaylistIndex];
      setDevelopersVideoHeading(developersPlaylistBaseTitle, developersPlaylistIndex, developersPlaylistUrls.length);
      developersVideoPlayer.setAttribute('title', (developersPlaylistBaseTitle || 'Video') + ' — part ' + (developersPlaylistIndex + 1));
      setVideoSrcWithOptionalFallback(pu, fu || null);
    } else if (developersPlaylistLoop && developersPlaylistUrls.length > 0) {
      developersPlaylistIndex = 0;
      var pu0 = developersPlaylistUrls[0];
      var fu0 = developersPlaylistFallbackUrls && developersPlaylistFallbackUrls[0];
      setDevelopersVideoHeading(developersPlaylistBaseTitle, 0, developersPlaylistUrls.length);
      developersVideoPlayer.setAttribute('title', (developersPlaylistBaseTitle || 'Video') + ' — part 1');
      setVideoSrcWithOptionalFallback(pu0, fu0 || null);
    } else {
      clearDevelopersPlaylistState();
    }
  }

  function clearDevelopersPlaylistState() {
    if (developersVideoPlayer) {
      developersVideoPlayer.removeEventListener('ended', onDevelopersVideoEnded);
      developersVideoPlayer.onerror = null;
    }
    developersPlaylistUrls = null;
    developersPlaylistFallbackUrls = null;
    developersPlaylistIndex = 0;
    developersPlaylistBaseTitle = null;
    developersPlaylistLoop = false;
  }

  function setVideoSrcWithOptionalFallback(primarySrc, fallbackSrc) {
    if (!developersVideoPlayer) return;
    developersVideoPlayer.onerror = null;
    developersVideoPlayer.src = primarySrc;
    if (fallbackSrc && fallbackSrc !== primarySrc) {
      developersVideoPlayer.onerror = function () {
        developersVideoPlayer.onerror = null;
        developersVideoPlayer.src = fallbackSrc;
        developersVideoPlayer.play().catch(function () {});
      };
    }
    developersVideoPlayer.play().catch(function () {});
  }

  function closeDevelopersVideoLightbox() {
    if (!developersVideoLightbox || developersVideoLightbox.hidden) return false;
    clearDevelopersPlaylistState();
    developersVideoLightbox.hidden = true;
    developersVideoLightbox.setAttribute('aria-hidden', 'true');
    document.body.style.overflow = '';
    if (developersVideoPlayer) {
      developersVideoPlayer.onerror = null;
      developersVideoPlayer.pause();
      developersVideoPlayer.removeAttribute('src');
      developersVideoPlayer.load();
    }
    if (lastDevelopersVideoTrigger) lastDevelopersVideoTrigger.focus();
    return true;
  }

  function openDevelopersVideoLightbox(src, title, trigger, fallbackSrc) {
    if (!developersVideoLightbox || !developersVideoPlayer) return;
    clearDevelopersPlaylistState();
    lastDevelopersVideoTrigger = trigger || null;
    setDevelopersVideoHeading(title || 'Video', 0, 1);
    developersVideoPlayer.setAttribute('title', title || 'Capability demo');
    developersVideoLightbox.hidden = false;
    developersVideoLightbox.removeAttribute('aria-hidden');
    document.body.style.overflow = 'hidden';
    var closeVBtn = developersVideoLightbox.querySelector('.image-lightbox__close');
    if (closeVBtn) closeVBtn.focus();
    setVideoSrcWithOptionalFallback(src, fallbackSrc || null);
  }

  function openDevelopersVideoPlaylist(urls, title, trigger, fallbackUrls, loop) {
    if (!developersVideoLightbox || !developersVideoPlayer || !urls || urls.length === 0) return;
    clearDevelopersPlaylistState();
    lastDevelopersVideoTrigger = trigger || null;
    developersPlaylistLoop = !!loop;
    developersPlaylistUrls = urls;
    developersPlaylistIndex = 0;
    developersPlaylistBaseTitle = title || 'Video';
    developersPlaylistFallbackUrls = null;
    if (fallbackUrls && fallbackUrls.length === urls.length) {
      developersPlaylistFallbackUrls = fallbackUrls;
    }
    setDevelopersVideoHeading(developersPlaylistBaseTitle, 0, urls.length);
    developersVideoPlayer.setAttribute('title', (developersPlaylistBaseTitle || 'Video') + ' — part 1');
    developersVideoLightbox.hidden = false;
    developersVideoLightbox.removeAttribute('aria-hidden');
    document.body.style.overflow = 'hidden';
    var closeVBtn = developersVideoLightbox.querySelector('.image-lightbox__close');
    if (closeVBtn) closeVBtn.focus();
    developersVideoPlayer.addEventListener('ended', onDevelopersVideoEnded);
    var fu0 = developersPlaylistFallbackUrls ? developersPlaylistFallbackUrls[0] : null;
    setVideoSrcWithOptionalFallback(urls[0], fu0);
  }

  document.querySelectorAll('[data-developers-video-open]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var title = btn.getAttribute('data-video-title') || 'Video';
      var playlist = btn.getAttribute('data-video-playlist');
      var fallbackSrc = btn.getAttribute('data-video-fallback-src');
      var fallbackPlaylist = btn.getAttribute('data-video-fallback-playlist');
      if (playlist) {
        var urls = playlist.split('|').map(function (s) {
          return s.trim();
        }).filter(Boolean);
        var fbUrls = null;
        if (fallbackPlaylist) {
          fbUrls = fallbackPlaylist.split('|').map(function (s) {
            return s.trim();
          }).filter(Boolean);
          if (fbUrls.length !== urls.length) fbUrls = null;
        }
        var loopPl = btn.hasAttribute('data-video-playlist-loop');
        if (urls.length) openDevelopersVideoPlaylist(urls, title, btn, fbUrls, loopPl);
        return;
      }
      var src = btn.getAttribute('data-video-src');
      if (src) openDevelopersVideoLightbox(src, title, btn, fallbackSrc);
    });
  });

  if (developersVideoLightbox) {
    developersVideoLightbox.addEventListener('click', function (e) {
      if (e.target.closest(lightboxDismissSelector)) closeDevelopersVideoLightbox();
    });
  }

  var interiorCdPdfLightbox = document.getElementById('interior-cd-pdf-lightbox');
  var interiorCdPdfTitle = document.getElementById('interior-cd-pdf-lightbox-title');
  var interiorCdPdfFrame = document.getElementById('interior-cd-pdf-lightbox-frame');
  var interiorCdPdfOpenTab = document.getElementById('interior-cd-pdf-lightbox-open-tab');
  var interiorCdPdfTryFallback = document.getElementById('interior-cd-pdf-try-fallback');
  var lastPdfPreviewTrigger = null;
  var lastPdfPrimarySrc = null;
  var lastPdfFallbackSrc = null;

  function closeInteriorCdPdfLightbox() {
    if (!interiorCdPdfLightbox || interiorCdPdfLightbox.hidden) return false;
    interiorCdPdfLightbox.hidden = true;
    interiorCdPdfLightbox.setAttribute('aria-hidden', 'true');
    document.body.style.overflow = '';
    if (interiorCdPdfFrame) interiorCdPdfFrame.setAttribute('src', 'about:blank');
    if (interiorCdPdfOpenTab) interiorCdPdfOpenTab.setAttribute('href', '#');
    if (interiorCdPdfTryFallback) interiorCdPdfTryFallback.hidden = true;
    lastPdfPrimarySrc = null;
    lastPdfFallbackSrc = null;
    if (lastPdfPreviewTrigger) lastPdfPreviewTrigger.focus();
    return true;
  }

  function openInteriorCdPdfLightbox(primarySrc, fallbackSrc, title, trigger) {
    if (!interiorCdPdfLightbox || !interiorCdPdfFrame) return;
    lastPdfPreviewTrigger = trigger || null;
    lastPdfPrimarySrc = primarySrc || null;
    lastPdfFallbackSrc = fallbackSrc || null;
    if (interiorCdPdfTitle) interiorCdPdfTitle.textContent = title || 'Document';
    if (interiorCdPdfOpenTab && primarySrc) {
      interiorCdPdfOpenTab.setAttribute('href', primarySrc);
    }
    if (interiorCdPdfTryFallback) {
      interiorCdPdfTryFallback.hidden = !fallbackSrc;
    }
    interiorCdPdfLightbox.hidden = false;
    interiorCdPdfLightbox.removeAttribute('aria-hidden');
    document.body.style.overflow = 'hidden';
    if (primarySrc) interiorCdPdfFrame.setAttribute('src', primarySrc);
    var closePdfBtn = interiorCdPdfLightbox.querySelector('.image-lightbox__close');
    if (closePdfBtn) closePdfBtn.focus();
  }

  document.querySelectorAll('[data-pdf-preview-open]').forEach(function (btn) {
    btn.addEventListener('click', function (e) {
      e.preventDefault();
      var title = btn.getAttribute('data-pdf-title') || 'Document';
      var src = btn.getAttribute('data-pdf-src');
      var fallback = btn.getAttribute('data-pdf-fallback-src');
      if (src) openInteriorCdPdfLightbox(src, fallback, title, btn);
      else if (fallback) openInteriorCdPdfLightbox(fallback, null, title, btn);
    });
  });

  if (interiorCdPdfTryFallback) {
    interiorCdPdfTryFallback.addEventListener('click', function () {
      if (!lastPdfFallbackSrc || !interiorCdPdfFrame) return;
      interiorCdPdfFrame.setAttribute('src', lastPdfFallbackSrc);
      if (interiorCdPdfOpenTab) interiorCdPdfOpenTab.setAttribute('href', lastPdfFallbackSrc);
    });
  }

  if (interiorCdPdfLightbox) {
    interiorCdPdfLightbox.addEventListener('click', function (e) {
      if (e.target.closest(lightboxDismissSelector)) closeInteriorCdPdfLightbox();
    });
  }

  /* --- VR Tour lightbox --- */
  var vrTourLightbox = document.getElementById('vr-tour-lightbox');
  var vrTourFrame = document.getElementById('vr-tour-lightbox-frame');
  var vrTourTitle = document.getElementById('vr-tour-lightbox-title');
  var lastVrTourTrigger = null;

  function closeVrTourLightbox() {
    if (!vrTourLightbox || vrTourLightbox.hidden) return false;
    vrTourLightbox.hidden = true;
    vrTourLightbox.setAttribute('aria-hidden', 'true');
    document.body.style.overflow = '';
    if (vrTourFrame) vrTourFrame.setAttribute('src', 'about:blank');
    if (lastVrTourTrigger) lastVrTourTrigger.focus();
    return true;
  }

  function openVrTourLightbox(src, title, trigger) {
    if (!vrTourLightbox || !vrTourFrame) return;
    lastVrTourTrigger = trigger || null;
    if (vrTourTitle) vrTourTitle.textContent = title || 'VR Tour';
    vrTourLightbox.hidden = false;
    vrTourLightbox.removeAttribute('aria-hidden');
    document.body.style.overflow = 'hidden';
    vrTourFrame.setAttribute('src', src);
    var closeBtn = vrTourLightbox.querySelector('.image-lightbox__close');
    if (closeBtn) closeBtn.focus();
  }

  document.querySelectorAll('[data-vr-tour-open]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var title = btn.getAttribute('data-vr-title') || 'VR Tour';
      var src = btn.getAttribute('data-vr-src');
      if (src) openVrTourLightbox(src, title, btn);
    });
  });

  if (vrTourLightbox) {
    vrTourLightbox.addEventListener('click', function (e) {
      if (e.target.closest(lightboxDismissSelector)) closeVrTourLightbox();
    });
  }

  var closeHeroLightbox = wireImageLightbox(heroLightbox, heroZoomTrigger);
  var closeTimelineLightbox = wireImageLightbox(timelineLightbox, timelineZoomTrigger);
  var closeDevelopersLightbox1 = wireImageLightbox(developersLightbox1, developersTrigger1);
  var closeDevelopersLightbox2 = wireImageLightbox(developersLightbox2, developersTrigger2);

  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') {
      if (heroLightbox && !heroLightbox.hidden) {
        closeHeroLightbox();
        return;
      }
      if (closeDevelopersLightbox1()) return;
      if (closeDevelopersLightbox2()) return;
      if (closeVrTourLightbox()) return;
      if (closeInteriorCdPdfLightbox()) return;
      if (closeDevelopersVideoLightbox()) return;
      if (closeTimelineLightbox()) return;
      closeNavDropdowns();
    }
  });

  /* Developers page: toggle key drop vs wine wall */
  var optionsToggle = document.getElementById('developers-options-toggle');
  var optionsImg = document.getElementById('developers-options-img');
  var optionsCaption = document.getElementById('developers-options-caption');
  if (optionsToggle && optionsImg) {
    var keyDropSrc = 'assets/developers/key-drop.png';
    var wineSrc = 'assets/developers/winewall-12-29-25.png';
    var keyDropAlt = 'Interior hallway with built-in key drop cabinetry and wood finishes.';
    var wineAlt = 'Interior hallway with glass-enclosed wine wall and warm accent lighting.';
    var showingKeyDrop = true;
    optionsToggle.addEventListener('click', function () {
      showingKeyDrop = !showingKeyDrop;
      if (showingKeyDrop) {
        optionsImg.src = keyDropSrc;
        optionsImg.alt = keyDropAlt;
        optionsToggle.setAttribute('aria-label', 'Click to See Option');
        optionsToggle.setAttribute('aria-pressed', 'false');
        if (optionsCaption) optionsCaption.textContent = 'Click to See Option';
      } else {
        optionsImg.src = wineSrc;
        optionsImg.alt = wineAlt;
        optionsToggle.setAttribute('aria-label', 'Click to Go Back');
        optionsToggle.setAttribute('aria-pressed', 'true');
        if (optionsCaption) optionsCaption.textContent = 'Click to Go Back';
      }
    });
  }

  /* Contact page: mailto + fallback when no native email app opens */
  var emailUs = document.getElementById('contact-email-us');
  var emailFallback = document.getElementById('email-manual-fallback');
  if (emailUs && emailFallback) {
    var EMAIL = 'hello@craydl.com';
    var fallbackTimer;
    var hideFallback = function () {
      emailFallback.hidden = true;
    };
    var showFallbackIfStillHere = function () {
      if (document.visibilityState === 'visible') {
        emailFallback.hidden = false;
      }
    };

    emailUs.addEventListener('click', function () {
      if (fallbackTimer) clearTimeout(fallbackTimer);
      hideFallback();

      var cancelled = false;
      var cancel = function () {
        cancelled = true;
        if (fallbackTimer) clearTimeout(fallbackTimer);
        document.removeEventListener('visibilitychange', onVis);
        window.removeEventListener('pagehide', cancel);
      };
      var onVis = function () {
        if (document.hidden) cancel();
      };

      document.addEventListener('visibilitychange', onVis);
      window.addEventListener('pagehide', cancel, { once: true });

      fallbackTimer = setTimeout(function () {
        document.removeEventListener('visibilitychange', onVis);
        if (!cancelled) showFallbackIfStillHere();
      }, 2800);
    });

    var dismissBtn = document.getElementById('dismiss-email-fallback');
    if (dismissBtn) dismissBtn.addEventListener('click', hideFallback);

    var copyBtn = document.getElementById('copy-email-address');
    if (copyBtn) {
      copyBtn.addEventListener('click', function () {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(EMAIL).then(function () {
            var t = copyBtn.textContent;
            copyBtn.textContent = 'Copied!';
            setTimeout(function () {
              copyBtn.textContent = t;
            }, 2000);
          });
        } else {
          window.prompt('Copy this email address:', EMAIL);
        }
      });
    }
  }

  /* In-page anchors from nav: close dropdowns and mobile menu */
  var navMainEl = document.querySelector('#nav-main');
  var navToggleEl = document.querySelector('.nav-toggle');
  document.querySelectorAll('.nav-main a[href^="#"]').forEach(function (a) {
    a.addEventListener('click', function () {
      closeNavDropdowns();
      if (navMainEl && navMainEl.classList.contains('is-open') && window.matchMedia('(max-width: 768px)').matches) {
        navMainEl.classList.remove('is-open');
        if (navToggleEl) {
          navToggleEl.setAttribute('aria-expanded', 'false');
          navToggleEl.textContent = '☰';
        }
      }
    });
  });

  /* FAQ: open the matching <details> when the URL hash targets its id */
  function openFaqFromHash() {
    var id = window.location.hash.slice(1);
    if (!id) return;
    var el = document.getElementById(id);
    if (el && el.tagName === 'DETAILS') {
      el.open = true;
      el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }
  window.addEventListener('hashchange', openFaqFromHash);

  /* Keep a #hash target in view while images/video above it finish loading
     (otherwise late layout shifts push it down the page). Stops on user input. */
  (function holdHashTarget() {
    var id = window.location.hash.slice(1);
    var el = id && document.getElementById(id);
    if (!el || el.tagName === 'DETAILS') return;
    var stop = false;
    function cancel() { stop = true; }
    ['wheel', 'touchstart', 'keydown', 'mousedown'].forEach(function (ev) {
      window.addEventListener(ev, cancel, { once: true, passive: true });
    });
    function realign() { if (!stop) el.scrollIntoView({ block: 'start' }); }
    var start = Date.now();
    (function tick() {
      realign();
      if (!stop && Date.now() - start < 4000) setTimeout(tick, 150);
    })();
    window.addEventListener('load', realign);
  })();

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', openFaqFromHash);
  } else {
    openFaqFromHash();
  }

  document.addEventListener('click', function (e) {
    var a = e.target.closest && e.target.closest('a[href^="#faq-"]');
    if (!a) return;
    var id = a.getAttribute('href').slice(1);
    window.setTimeout(function () {
      var el = document.getElementById(id);
      if (el && el.tagName === 'DETAILS') el.open = true;
    }, 0);
  });
  /* Generic image zoom — creates a fullscreen overlay on click */
  var zoomButtons = Array.prototype.slice.call(document.querySelectorAll('.homeowner-process__zoom'));
  // Hero and roadmap images only have dedicated lightbox markup on the home page;
  // everywhere else they fall back to this overlay.
  if (heroZoomTrigger && !heroLightbox) zoomButtons.push(heroZoomTrigger);
  if (timelineZoomTrigger && !timelineLightbox) zoomButtons.push(timelineZoomTrigger);
  var zoomOverlay = null;

  function closeZoomOverlay() {
    if (zoomOverlay) {
      zoomOverlay.remove();
      zoomOverlay = null;
      document.body.style.overflow = '';
    }
  }

  zoomButtons.forEach(function (btn) {
    btn.addEventListener('click', function () {
      var img = btn.querySelector('img');
      if (!img) return;

      closeZoomOverlay();

      zoomOverlay = document.createElement('div');
      zoomOverlay.className = 'image-zoom-overlay';
      zoomOverlay.setAttribute('role', 'dialog');
      zoomOverlay.setAttribute('aria-label', 'Full screen image');
      zoomOverlay.innerHTML =
        '<button type="button" class="image-zoom-overlay__close" aria-label="Close">&times;</button>';
      var zoomImg = document.createElement('img');
      zoomImg.className = 'image-zoom-overlay__img';
      zoomImg.src = img.currentSrc || img.src;
      zoomImg.alt = img.alt || '';
      zoomOverlay.appendChild(zoomImg);

      document.body.appendChild(zoomOverlay);
      document.body.style.overflow = 'hidden';

      zoomOverlay.querySelector('.image-zoom-overlay__close').focus();
      zoomOverlay.addEventListener('click', function (e) {
        if (e.target === zoomOverlay || e.target.classList.contains('image-zoom-overlay__close')) {
          closeZoomOverlay();
          btn.focus();
        }
      });
    });
  });

  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && zoomOverlay) closeZoomOverlay();
  });

  var interiorContextBanner = document.getElementById('developers-contextual-return-interior');
  if (interiorContextBanner) {
    try {
      if (new URLSearchParams(window.location.search).get('from') === 'interior-designers') {
        interiorContextBanner.hidden = false;
      }
    } catch (err) { /* ignore */ }
  }


  // Live walkthrough embeds (Pixel Streaming): load the iframe only when the visitor clicks Launch,
  // or right away if the element has data-autoload.
  document.querySelectorAll("[data-live-embed]").forEach(function (box) {
    function launch() {
      if (box.classList.contains("is-live")) return;
      var f = document.createElement("iframe");
      f.src = box.getAttribute("data-src");
      f.title = box.getAttribute("data-title") || "Live walkthrough";
      f.allow = "autoplay; fullscreen; gamepad; xr-spatial-tracking; clipboard-write";
      f.setAttribute("allowfullscreen", "");
      box.appendChild(f);
      box.classList.add("is-live");
      try { if (window.gtag) window.gtag("event", "live_walkthrough_launch", { src: f.src }); } catch (e) {}
    }
    var btn = box.querySelector(".live-embed__launch");
    if (btn) btn.addEventListener("click", launch);
    if (box.hasAttribute("data-autoload")) launch();
  });

})();

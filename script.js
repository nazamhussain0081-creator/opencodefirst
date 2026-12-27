/**
 * Mercy General Hospital - Frontend Interactions & Animations
 * Handles: scroll reveal animations, stat counters, mobile nav,
 * header scroll state, appointment form submission, and back-to-top.
 */
(() => {
  'use strict';

  // ---------- Utility ----------
  const prefersReducedMotion = () =>
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const qs = (sel, ctx = document) => ctx.querySelector(sel);
  const qsa = (sel, ctx = document) => Array.from(ctx.querySelectorAll(sel));

  // ---------- Header scroll state ----------
  function initHeader() {
    const header = qs('.site-header');
    if (!header) return;

    const onScroll = () => {
      if (window.scrollY > 10) {
        header.classList.add('is-scrolled');
      } else {
        header.classList.remove('is-scrolled');
      }
    };

    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
  }

  // ---------- Mobile nav close on link click ----------
  function initMobileNav() {
    const toggle = qs('#nav-toggle');
    const nav = qs('.main-nav');
    if (!toggle || !nav) return;

    qsa('a', nav).forEach((link) => {
      link.addEventListener('click', () => {
        toggle.checked = false;
      });
    });

    // Close menu when clicking outside
    document.addEventListener('click', (e) => {
      if (!toggle.checked) return;
      const header = qs('.site-header');
      if (header && !header.contains(e.target)) {
        toggle.checked = false;
      }
    });

    // Close on Escape
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && toggle.checked) {
        toggle.checked = false;
        const label = qs('label[for="nav-toggle"]');
        if (label) label.focus();
      }
    });
  }

  // ---------- Smooth anchor scrolling (with header offset) ----------
  function initSmoothScroll() {
    const header = qs('.site-header');
    const headerHeight = () => (header ? header.offsetHeight : 0);

    qsa('a[href^="#"]').forEach((anchor) => {
      anchor.addEventListener('click', (e) => {
        const targetId = anchor.getAttribute('href');
        if (!targetId || targetId === '#') return;
        const target = qs(targetId);
        if (!target) return;

        e.preventDefault();
        const top = target.getBoundingClientRect().top + window.scrollY - headerHeight() + 2;
        window.scrollTo({
          top: Math.max(top, 0),
          behavior: prefersReducedMotion() ? 'auto' : 'smooth'
        });

        // Update hash without jump
        history.pushState(null, '', targetId);
      });
    });
  }

  // ---------- Scroll reveal animations ----------
  function initReveal() {
    const elements = qsa('.reveal');
    if (!elements.length) return;

    // If reduced motion is preferred, show everything immediately.
    if (prefersReducedMotion()) {
      elements.forEach((el) => el.classList.add('is-visible'));
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add('is-visible');
            observer.unobserve(entry.target); // animate once
          }
        });
      },
      {
        threshold: 0.15,
        rootMargin: '0px 0px -40px 0px'
      }
    );

    elements.forEach((el) => observer.observe(el));
  }

  // ---------- Animated stat counters ----------
  function parseStatValue(text) {
    const raw = String(text).trim();
    const match = raw.match(/^(\d+(?:\.\d+)?)(.*)$/);
    if (!match) return { value: 0, suffix: raw };
    return { value: parseFloat(match[1]), suffix: match[2] || '' };
  }

  function animateCounter(el) {
    const original = el.getAttribute('data-target') || el.textContent;
    const { value, suffix } = parseStatValue(original);
    if (!value || prefersReducedMotion()) {
      el.textContent = original;
      return;
    }

    const duration = 1800;
    const start = performance.now();
    const startValue = 0;

    function tick(now) {
      const elapsed = now - start;
      const progress = Math.min(elapsed / duration, 1);
      // Ease out cubic
      const eased = 1 - Math.pow(1 - progress, 3);
      const current = startValue + (value - startValue) * eased;

      // Format: keep integer unless original had decimal
      const display = Number.isInteger(value) ? Math.round(current) : current.toFixed(1);
      el.textContent = display + suffix;

      if (progress < 1) {
        requestAnimationFrame(tick);
      } else {
        el.textContent = original.trim();
      }
    }

    requestAnimationFrame(tick);
  }

  function initCounters() {
    const counters = qsa('[data-count]');
    if (!counters.length) return;

    if (prefersReducedMotion()) return;

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            animateCounter(entry.target);
            observer.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.4 }
    );

    counters.forEach((el) => {
      // Store the original display value as target
      if (!el.getAttribute('data-target')) {
        el.setAttribute('data-target', el.textContent.trim());
      }
      // Set initial to 0 + suffix for a nice effect
      const { suffix } = parseStatValue(el.getAttribute('data-target'));
      el.textContent = '0' + suffix;
      observer.observe(el);
    });
  }

  // ---------- Appointment form ----------
  function initAppointmentForm() {
    const form = qs('#appointment-form');
    if (!form) return;

    const statusEl = qs('#form-status');
    const submitBtn = qs('#submit-btn');

    const setStatus = (message, type) => {
      if (!statusEl) return;
      statusEl.textContent = message;
      statusEl.className = 'form-status ' + (type ? 'is-' + type : '');
      statusEl.hidden = !message;
    };

    const setLoading = (loading) => {
      if (!submitBtn) return;
      submitBtn.disabled = loading;
      submitBtn.classList.toggle('is-loading', loading);
      submitBtn.querySelector('.btn-text').textContent = loading ? 'Sending...' : 'Request Appointment';
    };

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      setStatus('', '');

      // Basic client-side validation
      const name = qs('#name').value.trim();
      const phone = qs('#phone').value.trim();
      const email = qs('#email').value.trim();

      const errors = [];
      if (name.length < 2) errors.push('Please enter your full name.');
      if (phone.length < 7) errors.push('Please enter a valid phone number.');
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) errors.push('Please enter a valid email address.');

      if (errors.length) {
        setStatus(errors.join(' '), 'error');
        return;
      }

      const payload = {
        name,
        phone,
        email,
        department: qs('#department').value,
        date: qs('#date').value,
        message: qs('#message').value.trim()
      };

      setLoading(true);

      try {
        const res = await fetch('/api/appointments', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });

        const data = await res.json().catch(() => ({}));

        if (!res.ok || !data.ok) {
          const msg = (data && data.errors && data.errors.join(' ')) || 'Something went wrong. Please try again.';
          setStatus(msg, 'error');
          return;
        }

        setStatus(data.message || 'Appointment request received. We will contact you soon.', 'success');
        form.reset();
      } catch (err) {
        // When opened as a static file (no Node server), fall back to a friendly demo message.
        const isFile = window.location.protocol === 'file:';
        if (isFile) {
          setStatus('Demo mode: your request was not sent because no server is running. Start the Node.js server (npm start) to enable form submission.', 'info');
        } else {
          setStatus('Unable to submit right now. Please call us at +1 (800) 555-1234.', 'error');
        }
      } finally {
        setLoading(false);
      }
    });
  }

  // ---------- Back to top button ----------
  function initBackToTop() {
    const btn = qs('#back-to-top');
    if (!btn) return;

    const toggle = () => {
      if (window.scrollY > 500) {
        btn.classList.add('is-visible');
      } else {
        btn.classList.remove('is-visible');
      }
    };

    window.addEventListener('scroll', toggle, { passive: true });
    toggle();

    btn.addEventListener('click', () => {
      window.scrollTo({
        top: 0,
        behavior: prefersReducedMotion() ? 'auto' : 'smooth'
      });
    });
  }

  // ---------- Set minimum date for appointment to today ----------
  function initDateMin() {
    const dateInput = qs('#date');
    if (!dateInput) return;
    const today = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    const local = today.getFullYear() + '-' + pad(today.getMonth() + 1) + '-' + pad(today.getDate());
    dateInput.min = local;
  }

  // ---------- Init ----------
  function init() {
    document.documentElement.classList.add('js');
    initHeader();
    initMobileNav();
    initSmoothScroll();
    initReveal();
    initCounters();
    initAppointmentForm();
    initBackToTop();
    initDateMin();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();

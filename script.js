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

    const currentPage = window.location.pathname.split('/').pop() || 'index.html';

    qsa('a[href*="#"]').forEach((anchor) => {
      anchor.addEventListener('click', (e) => {
        const href = anchor.getAttribute('href');
        if (!href || href === '#') return;

        let targetId;
        if (href.startsWith('#')) {
          targetId = href;
        } else {
          const [page, hash] = href.split('#');
          if (!hash || (page && page.split('/').pop() !== currentPage)) return;
          targetId = '#' + hash;
        }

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

  // ---------- Form helpers ----------
  const setStatus = (statusEl, message, type) => {
    if (!statusEl) return;
    statusEl.textContent = message;
    statusEl.className = 'form-status ' + (type ? 'is-' + type : '');
    statusEl.hidden = !message;
  };

  const setFieldError = (form, fieldId, message) => {
    const field = qs('#' + fieldId, form);
    const errorEl = qs('[data-error-for="' + fieldId + '"]', form);
    if (field) field.classList.toggle('has-error', Boolean(message));
    if (errorEl) {
      errorEl.textContent = message || '';
      errorEl.classList.toggle('show', Boolean(message));
    }
  };

  const clearFieldErrors = (form) => {
    qsa('.has-error', form).forEach((el) => el.classList.remove('has-error'));
    qsa('[data-error-for]', form).forEach((el) => {
      el.textContent = '';
      el.classList.remove('show');
    });
  };

  // ---------- Doctor dropdown by department ----------
  const DOCTORS_BY_DEPARTMENT = {
    'Cardiology': [
      { name: 'Dr. Sarah Mitchell', role: 'Chief Cardiologist' },
      { name: 'Dr. Hannah Patel', role: 'Interventional Cardiologist' }
    ],
    'Pediatrics': [
      { name: 'Dr. Emily Chen', role: 'Head of Pediatrics' },
      { name: 'Dr. Noah Bennett', role: 'Pediatric Specialist' }
    ],
    'Orthopedics': [
      { name: 'Dr. Michael Ross', role: 'Orthopedic Surgeon' },
      { name: 'Dr. David Alvarez', role: 'Orthopedic Specialist' }
    ],
    'Neurology': [
      { name: 'Dr. James Carter', role: 'Senior Neurologist' },
      { name: 'Dr. Priya Nair', role: 'Neurologist' }
    ],
    'General Medicine': [
      { name: 'Dr. Olivia Brooks', role: 'Senior General Physician' },
      { name: 'Dr. Daniel Kim', role: 'Family Medicine Specialist' }
    ],
    'Emergency': [
      { name: 'Dr. Robert Hayes', role: 'Emergency Medicine Lead' },
      { name: 'Dr. Amina Yusuf', role: 'Emergency Physician' }
    ]
  };

  function initDoctorDropdown() {
    const department = qs('#department');
    const doctor = qs('#doctor');
    if (!department || !doctor) return;

    const populate = () => {
      const list = DOCTORS_BY_DEPARTMENT[department.value] || [];
      doctor.innerHTML = '';
      const placeholder = document.createElement('option');
      placeholder.value = '';
      placeholder.textContent = list.length ? 'Select a doctor (optional)' : 'Select a department first';
      doctor.appendChild(placeholder);
      list.forEach((d) => {
        const opt = document.createElement('option');
        opt.value = d.name;
        opt.textContent = d.name + ' — ' + d.role;
        doctor.appendChild(opt);
      });
      doctor.disabled = !list.length;
    };

    department.addEventListener('change', populate);
    populate();
  }

  // ---------- Appointment form ----------
  function initAppointmentForm() {
    const form = qs('#appointment-form');
    if (!form) return;

    const statusEl = qs('#form-status');
    const submitBtn = qs('#submit-btn');
    const btnText = submitBtn ? qs('.btn-text', submitBtn) : null;
    const defaultBtnText = btnText ? btnText.textContent : 'Request Appointment';

    const setLoading = (loading) => {
      if (!submitBtn) return;
      submitBtn.disabled = loading;
      submitBtn.classList.toggle('is-loading', loading);
      if (btnText) btnText.textContent = loading ? 'Sending...' : defaultBtnText;
    };

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      setStatus(statusEl, '', '');
      clearFieldErrors(form);

      const field = (id) => (qs('#' + id, form) ? qs('#' + id, form).value.trim() : '');
      const name = field('name');
      const phone = field('phone');
      const email = field('email');
      const department = field('department');
      const doctor = field('doctor');
      const date = field('date');
      const time = field('time');
      const message = field('message');

      const errors = {};
      if (name.length < 2) errors.name = 'Please enter your full name.';
      if (phone.length < 7 || !/^[+\d\s().-]{7,}$/.test(phone)) errors.phone = 'Please enter a valid phone number.';
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) errors.email = 'Please enter a valid email address.';
      if (qs('#department', form) && !department) errors.department = 'Please select a department.';
      if (qs('#date', form)) {
        if (!date) {
          errors.date = 'Please choose a preferred date.';
        } else {
          const today = new Date();
          const pad = (n) => String(n).padStart(2, '0');
          const localToday = today.getFullYear() + '-' + pad(today.getMonth() + 1) + '-' + pad(today.getDate());
          if (date < localToday) errors.date = 'Please choose today or a future date.';
        }
      }
      if (qs('#time', form) && !time) errors.time = 'Please select a time slot.';

      const errorKeys = Object.keys(errors);
      errorKeys.forEach((key) => setFieldError(form, key, errors[key]));
      if (errorKeys.length) {
        setStatus(statusEl, 'Please correct the highlighted fields and try again.', 'error');
        const firstField = qs('#' + errorKeys[0], form);
        if (firstField) firstField.focus();
        return;
      }

      const payload = { name, phone, email, department, date, message };
      if (doctor) payload.doctor = doctor;
      if (time) payload.time = time;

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
          setStatus(statusEl, msg, 'error');
          return;
        }

        const ref = data.appointmentId ? ' Booking reference: ' + data.appointmentId + '.' : '';
        setStatus(statusEl, (data.message || 'Appointment request received. We will contact you soon.') + ref, 'success');
        form.reset();
        clearFieldErrors(form);
        if (qs('#doctor', form)) {
          const event = new Event('change');
          qs('#department', form).dispatchEvent(event);
        }
      } catch (err) {
        // When opened as a static file (no Node server), fall back to a friendly demo message.
        const isFile = window.location.protocol === 'file:';
        if (isFile) {
          setStatus(statusEl, 'Demo mode: your request was not sent because no server is running. Start the Node.js server (npm start) to enable form submission.', 'info');
        } else {
          setStatus(statusEl, 'Unable to submit right now. Please call us at +1 (800) 555-1234.', 'error');
        }
      } finally {
        setLoading(false);
      }
    });
  }

  // ---------- Contact form ----------
  function initContactForm() {
    const form = qs('#contact-form');
    if (!form) return;

    const statusEl = qs('#contact-form-status');
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      setStatus(statusEl, '', '');
      clearFieldErrors(form);

      const field = (id) => (qs('#' + id, form) ? qs('#' + id, form).value.trim() : '');
      const name = field('contact-name');
      const email = field('contact-email');
      const subject = field('contact-subject');
      const message = field('contact-message');

      const errors = {};
      if (name.length < 2) errors['contact-name'] = 'Please enter your name.';
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) errors['contact-email'] = 'Please enter a valid email address.';
      if (subject.length < 3) errors['contact-subject'] = 'Please enter a subject.';
      if (message.length < 10) errors['contact-message'] = 'Please enter at least 10 characters.';

      const errorKeys = Object.keys(errors);
      errorKeys.forEach((key) => setFieldError(form, key, errors[key]));
      if (errorKeys.length) {
        setStatus(statusEl, 'Please correct the highlighted fields and try again.', 'error');
        const firstField = qs('#' + errorKeys[0], form);
        if (firstField) firstField.focus();
        return;
      }

      setStatus(statusEl, 'Thank you, ' + name + '! Your message has been noted. For urgent questions, please call +1 (800) 555-1234 or email care@mercygeneral.com.', 'info');
      form.reset();
    });
  }

  // ---------- Doctors search & department filter ----------
  function initDoctorFilters() {
    const searchInput = qs('#doctor-search');
    const deptFilter = qs('#doctor-department');
    const cards = qsa('.doctor-card[data-name][data-department]');
    if (!searchInput || !deptFilter || !cards.length) return;

    const resultsNote = qs('#doctor-results-note');
    const noResults = qs('#no-doctor-results');
    const resetBtn = qs('#doctor-reset');

    const apply = () => {
      const term = searchInput.value.trim().toLowerCase();
      const dept = deptFilter.value;
      let visible = 0;

      cards.forEach((card) => {
        const name = (card.getAttribute('data-name') || '').toLowerCase();
        const role = (card.getAttribute('data-role') || '').toLowerCase();
        const matchesTerm = !term || name.includes(term) || role.includes(term);
        const matchesDept = !dept || card.getAttribute('data-department') === dept;
        const show = matchesTerm && matchesDept;
        card.classList.toggle('is-hidden', !show);
        if (show) visible += 1;
      });

      if (resultsNote) {
        resultsNote.textContent = 'Showing ' + visible + ' of ' + cards.length + ' doctors.';
      }
      if (noResults) noResults.classList.toggle('show', visible === 0);
    };

    searchInput.addEventListener('input', apply);
    deptFilter.addEventListener('change', apply);

    if (resetBtn) {
      resetBtn.addEventListener('click', () => {
        searchInput.value = '';
        deptFilter.value = '';
        apply();
      });
    }
  }

  // ---------- FAQ accordion ----------
  function initFaq() {
    const items = qsa('.faq-item');
    if (!items.length) return;

    items.forEach((item) => {
      const btn = qs('.faq-question', item);
      if (!btn) return;
      btn.addEventListener('click', () => {
        const isOpen = item.classList.contains('open');
        items.forEach((other) => {
          other.classList.remove('open');
          const otherBtn = qs('.faq-question', other);
          if (otherBtn) otherBtn.setAttribute('aria-expanded', 'false');
        });
        if (!isOpen) {
          item.classList.add('open');
          btn.setAttribute('aria-expanded', 'true');
        }
      });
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

  // ---------- Account navbar state & welcome message ----------
  function showWelcomeIfRequested(user) {
    const params = new URLSearchParams(window.location.search);
    if (params.get('welcome') !== '1') return;
    const hero = qs('.hero-content');
    if (!hero) return;

    // Remove the flag from the URL so refreshing does not repeat the message.
    params.delete('welcome');
    const clean = window.location.pathname + (params.toString() ? '?' + params.toString() : '') + window.location.hash;
    try {
      history.replaceState(null, '', clean);
    } catch (e) {
      // Ignore history restrictions on non-http pages.
    }

    const banner = document.createElement('div');
    banner.className = 'auth-welcome';
    banner.setAttribute('role', 'status');

    const text = document.createElement('p');
    text.textContent = 'Welcome, ' + user.name + '! You are now signed in.';

    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'auth-welcome-close';
    close.setAttribute('aria-label', 'Dismiss welcome message');
    close.textContent = '\u00d7';
    close.addEventListener('click', () => banner.remove());

    banner.append(text, close);
    hero.prepend(banner);
  }

  async function initAuthNav() {
    const nameEl = qs('[data-user-name]');
    const logoutBtn = qs('[data-logout-btn]');
    if (!nameEl && !logoutBtn) return;

    try {
      const res = await fetch('/api/me', { credentials: 'same-origin' });
      const data = await res.json();
      const user = data && data.user;
      if (user) {
        document.body.classList.add('is-logged-in');
        if (nameEl) nameEl.textContent = user.name;
        showWelcomeIfRequested(user);
      }
    } catch (e) {
      // Opened as a static file with no server: keep the guest navigation.
    }

    if (logoutBtn) {
      logoutBtn.addEventListener('click', async () => {
        try {
          await fetch('/api/logout', { method: 'POST', credentials: 'same-origin' });
        } finally {
          window.location.reload();
        }
      });
    }
  }

  // ---------- Init ----------
  function init() {
    document.documentElement.classList.add('js');
    initAuthNav();
    initHeader();
    initMobileNav();
    initSmoothScroll();
    initReveal();
    initCounters();
    initDoctorDropdown();
    initAppointmentForm();
    initContactForm();
    initDoctorFilters();
    initFaq();
    initBackToTop();
    initDateMin();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();

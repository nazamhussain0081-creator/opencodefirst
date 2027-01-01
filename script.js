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

  // ---------- Booking helpers ----------
  const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const formatHourLabel = (hour24) => {
    const h = ((Number(hour24) % 24) + 24) % 24;
    const hour12 = h % 12 === 0 ? 12 : h % 12;
    return `${hour12}:00 ${h >= 12 ? 'PM' : 'AM'}`;
  };
  const normalizeAvailableDays = (value) => {
    const raw = String(value || '').trim();
    if (!raw) return [];
    const out = [];
    const seen = new Set();
    for (const part of raw.split(',')) {
      const key = part.trim().slice(0, 3).toLowerCase();
      const match = DAY_NAMES.find((d) => d.toLowerCase() === key);
      if (match && !seen.has(match)) {
        seen.add(match);
        out.push(match);
      }
    }
    return out;
  };
  const availableDaysText = (value) => normalizeAvailableDays(value).join(', ') || 'Not set';
  const generateTimingText = (daysValue, startHour, endHour) => {
    const days = normalizeAvailableDays(daysValue);
    const dayPart = days.length ? days.join(', ') : 'Not set';
    return `${dayPart} · ${formatHourLabel(startHour)} - ${formatHourLabel(endHour)}`;
  };
  const buildTimeSlots = (startHour, endHour) => {
    const slots = [];
    for (let hour24 = startHour; hour24 <= endHour; hour24++) slots.push(formatHourLabel(hour24));
    return slots;
  };
  const getDayNameForDate = (dateStr) => {
    const [year, month, day] = String(dateStr || '').split('-').map(Number);
    if (!year || !month || !day) return null;
    const dt = new Date(year, month - 1, day);
    if (dt.getFullYear() !== year || dt.getMonth() !== month - 1 || dt.getDate() !== day) return null;
    return DAY_NAMES[dt.getDay()];
  };

  const DEPARTMENT_SPECIALIZATIONS = { 'Emergency': 'Emergency Care' };

  function localDateString(date = new Date()) {
    const pad = (n) => String(n).padStart(2, '0');
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  }

  function validateBookingDate(date) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return 'Please choose a valid date.';
    const [year, month, day] = date.split('-').map(Number);
    const parsed = new Date(year, month - 1, day);
    if (parsed.getFullYear() !== year || parsed.getMonth() !== month - 1 || parsed.getDate() !== day) {
      return 'Please choose a valid date.';
    }
    if (date < localDateString()) return 'Please choose today or a future date.';
    return null;
  }

  function readServerError(res, text) {
    let data = {};
    try {
      data = text ? JSON.parse(text) : {};
    } catch {
      data = { errors: [text] };
    }
    if (Array.isArray(data.errors) && data.errors.length) return { data, message: data.errors.join(' ') };
    return { data, message: data.message || data.error || text || `Server returned status ${res.status}` };
  }

  // ---------- Booking login guard ----------
  async function initBookingGuard() {
    const form = qs('#appointment-form');
    if (!form || !qs('#doctor', form)) return; // Only the real booking page needs this.

    try {
      const res = await fetch('/api/me', { credentials: 'same-origin' });
      const data = await res.json();
      const user = data && data.user;

      if (!user || user.role !== 'patient') {
        window.location.href = 'login.html?message=' + encodeURIComponent('Please login first to book an appointment');
        return;
      }

      ['name', 'phone', 'email'].forEach((id) => {
        const input = qs('#' + id, form);
        if (input && user[id]) input.value = user[id];
      });
    } catch (err) {
      setStatus(qs('#form-status', form), err.message || 'Unable to reach the server.', 'error');
    }
  }

  // ---------- Doctor dropdown from /api/doctors & time slots ----------
  function initDoctorDropdown() {
    const form = qs('#appointment-form');
    const department = qs('#department', form);
    const doctor = qs('#doctor', form);
    const time = qs('#time', form);
    const date = qs('#date', form);
    if (!department || !doctor) return;

    let doctors = [];
    let availabilitySeq = 0;
    const availabilityMessage = qs('#availability-message');
    const submitBtn = qs('#submit-btn', form);
    const setAvailabilityMessage = (message, type = 'warning') => {
      if (!availabilityMessage) return;
      availabilityMessage.textContent = message || '';
      availabilityMessage.className = 'availability-message ' + (message ? 'is-' + type : '');
      availabilityMessage.hidden = !message;
    };
    const setSubmitDisabled = (disabled) => {
      if (submitBtn) submitBtn.disabled = Boolean(disabled);
    };

    const renderTimeSlots = (slots = [], booked = [], enabled = false) => {
      if (!time) return;
      const previous = time.value;
      time.innerHTML = '';
      const placeholder = document.createElement('option');
      placeholder.value = '';
      placeholder.textContent = enabled ? 'Select a time slot' : 'Select a doctor and date first';
      time.appendChild(placeholder);
      slots.forEach((slot) => {
        const opt = document.createElement('option');
        const isBooked = booked.includes(slot);
        opt.value = slot;
        opt.disabled = !enabled || isBooked;
        opt.textContent = isBooked ? slot + ' (Booked)' : slot;
        time.appendChild(opt);
      });
      time.disabled = !enabled || !slots.length;
      time.value = enabled && slots.includes(previous) && !booked.includes(previous) ? previous : '';
    };

    const refreshAvailability = async () => {
      if (!time) return;
      const doctorId = doctor.value;
      const dateValue = date ? date.value.trim() : '';
      const seq = ++availabilitySeq;
      const selectedDoctor = doctors.find((d) => String(d.id) === String(doctorId));

      if (!doctorId || !selectedDoctor || !dateValue || validateBookingDate(dateValue)) {
        setAvailabilityMessage('');
        setSubmitDisabled(false);
        renderTimeSlots([], [], false);
        return;
      }

      const chosenDay = getDayNameForDate(dateValue);
      const availableDays = normalizeAvailableDays(selectedDoctor.available_days);
      if (chosenDay && !availableDays.includes(chosenDay)) {
        const msg = `Doctor is not available on this day. Available days: ${availableDaysText(selectedDoctor.available_days)}`;
        setAvailabilityMessage(msg);
        setSubmitDisabled(true);
        renderTimeSlots([], [], false);
        return;
      }

      setAvailabilityMessage('');
      setSubmitDisabled(false);
      try {
        const res = await fetch(
          '/api/booked-slots?doctorId=' + encodeURIComponent(doctorId) + '&date=' + encodeURIComponent(dateValue),
          { credentials: 'same-origin' }
        );
        const data = await res.json();
        if (seq !== availabilitySeq) return;
        if (!res.ok || !data.ok) {
          setAvailabilityMessage((data && data.error) || 'Unable to load time slots.', 'error');
          setSubmitDisabled(true);
          renderTimeSlots([], [], false);
          return;
        }
        if (data.available === false) {
          const msg = `Doctor is not available on this day. Available days: ${data.availableDaysText || availableDaysText(selectedDoctor.available_days)}`;
          setAvailabilityMessage(msg);
          setSubmitDisabled(true);
          renderTimeSlots([], [], false);
          return;
        }
        const slots = Array.isArray(data.slots) ? data.slots : [];
        renderTimeSlots(slots, Array.isArray(data.booked) ? data.booked : [], true);
      } catch {
        if (seq === availabilitySeq) {
          setAvailabilityMessage('Unable to load time slots. Please try again.', 'error');
          setSubmitDisabled(true);
          renderTimeSlots([], [], false);
        }
      }
    };

    const populateDoctors = () => {
      const specialization = DEPARTMENT_SPECIALIZATIONS[department.value] || department.value;
      const list = doctors.filter((d) => d.specialization === specialization);
      const previous = doctor.value;
      doctor.innerHTML = '';
      const placeholder = document.createElement('option');
      placeholder.value = '';
      placeholder.textContent = list.length ? 'Select a doctor' : (department.value ? 'No doctors available' : 'Select a department first');
      doctor.appendChild(placeholder);
      list.forEach((d) => {
        const opt = document.createElement('option');
        opt.value = String(d.id);
        opt.textContent = d.name + ' — ' + d.experience + ' (' + availableDaysText(d.available_days) + ')';
        doctor.appendChild(opt);
      });
      doctor.disabled = !list.length;
      doctor.value = list.some((d) => String(d.id) === previous) ? previous : '';
    };

    const loadDoctors = async () => {
      setAvailabilityMessage('');
      setSubmitDisabled(false);
      renderTimeSlots([], [], false);
      try {
        const res = await fetch('/api/doctors', { credentials: 'same-origin' });
        const data = await res.json();
        doctors = Array.isArray(data) ? data : [];
      } catch {
        doctors = [];
      }
      populateDoctors();
      refreshAvailability();
    };

    department.addEventListener('change', () => { populateDoctors(); refreshAvailability(); });
    doctor.addEventListener('change', refreshAvailability);
    if (date) {
      date.addEventListener('change', refreshAvailability);
      date.addEventListener('input', refreshAvailability);
    }
    loadDoctors();

    // Expose the refresh function for the form after a booking is made.
    form._getDoctors = () => doctors;
    form._refreshBookingSlots = refreshAvailability;
    form._resetBookingSelectors = () => {
      populateDoctors();
      setAvailabilityMessage('');
      setSubmitDisabled(false);
      renderTimeSlots([], [], false);
    };
  }

  // ---------- Appointment form ----------
  function initAppointmentForm() {
    const form = qs('#appointment-form');
    if (!form) return;

    const isBookingForm = Boolean(qs('#doctor', form) && qs('#time', form));
    const statusEl = qs('#form-status');
    const submitBtn = qs('#submit-btn');
    const btnText = submitBtn ? qs('.btn-text', submitBtn) : null;
    const defaultBtnText = btnText ? btnText.textContent : 'Request Appointment';

    let disabledBeforeLoad = false;
    const setLoading = (loading) => {
      if (!submitBtn) return;
      if (loading) disabledBeforeLoad = submitBtn.disabled;
      submitBtn.disabled = loading ? true : disabledBeforeLoad;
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
        if (!date) errors.date = 'Please choose a preferred date.';
        else if (isBookingForm) {
          const dateError = validateBookingDate(date);
          if (dateError) errors.date = dateError;
        } else if (date < localDateString()) {
          errors.date = 'Please choose today or a future date.';
        }
      }

      if (isBookingForm) {
        if (!doctor) errors.doctor = 'Please select a doctor.';
        if (!time) errors.time = 'Please select a time slot.';
        if (doctor && date && !errors.date) {
          const selectedDoctor = (typeof form._getDoctors === 'function' ? form._getDoctors() : []).find((d) => String(d.id) === String(doctor));
          const chosenDay = getDayNameForDate(date);
          if (selectedDoctor && chosenDay && !normalizeAvailableDays(selectedDoctor.available_days).includes(chosenDay)) {
            errors.date = `Doctor is not available on this day. Available days: ${availableDaysText(selectedDoctor.available_days)}`;
          }
        }
      }

      const errorKeys = Object.keys(errors);
      errorKeys.forEach((key) => setFieldError(form, key, errors[key]));
      if (errorKeys.length) {
        setStatus(statusEl, 'Please correct the highlighted fields and try again.', 'error');
        const firstField = qs('#' + errorKeys[0], form);
        if (firstField) firstField.focus();
        return;
      }

      const endpoint = isBookingForm ? '/api/appointments' : '/api/appointment-requests';
      const payload = isBookingForm
        ? { doctor_id: Number(doctor), date, time }
        : { name, phone, email, department, date, message };

      setLoading(true);

      try {
        const res = await fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify(payload)
        });

        const text = await res.text();
        const { data, message: errorMessage } = readServerError(res, text);

        if (!res.ok || !data.ok) {
          if (res.status === 401 && (errorMessage === 'Please login first to book an appointment' || data.message === 'Please login first to book an appointment')) {
            window.location.href = 'login.html?message=' + encodeURIComponent(errorMessage || data.message);
            return;
          }
          setStatus(statusEl, errorMessage, 'error');
          return;
        }

        setStatus(statusEl, data.message, 'success');
        form.reset();
        clearFieldErrors(form);
        if (isBookingForm && form._resetBookingSelectors) form._resetBookingSelectors();
      } catch (err) {
        setStatus(statusEl, err.message || 'Unable to reach the server.', 'error');
      } finally {
        setLoading(false);
        if (isBookingForm && form._refreshBookingSlots) form._refreshBookingSlots();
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
    const grid = qs('#doctors-grid') || qs('.doctors-grid');
    if (!searchInput || !deptFilter || !grid) return;

    const resultsNote = qs('#doctor-results-note');
    const noResults = qs('#no-doctor-results');
    const resetBtn = qs('#doctor-reset');

    const apply = () => {
      const cards = qsa('.doctor-card[data-name][data-department]', grid);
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
      if (noResults) noResults.classList.toggle('show', visible === 0 && cards.length > 0);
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

    grid._applyDoctorFilters = apply;
    apply();
  }

  // ---------- Doctors page (load from API) ----------
  function initDoctorsPage() {
    const grid = qs('#doctors-grid[data-dynamic]');
    if (!grid) return;

    const resultsNote = qs('#doctor-results-note');
    const DOCTOR_IMAGES = {
      'Dr. Sarah Mitchell': 'https://images.unsplash.com/photo-1559839734-2b71ea197ec2?q=80&w=800&auto=format&fit=crop',
      'Dr. James Carter': 'https://images.unsplash.com/photo-1612349317150-e413f6a5b16d?q=80&w=800&auto=format&fit=crop',
      'Dr. Emily Chen': 'https://images.unsplash.com/photo-1594824476967-48c8b964273f?q=80&w=800&auto=format&fit=crop',
      'Dr. Michael Ross': 'https://images.unsplash.com/photo-1622253692010-333f2da6031d?q=80&w=800&auto=format&fit=crop',
      'Dr. Hannah Patel': 'https://images.unsplash.com/photo-1651008376811-b90baee60c1f?q=80&w=800&auto=format&fit=crop',
      'Dr. Noah Bennett': 'https://images.unsplash.com/photo-1622902046580-2b47f47f5471?q=80&w=800&auto=format&fit=crop',
      'Dr. David Alvarez': 'https://images.unsplash.com/photo-1582750433449-648ed127bb54?q=80&w=800&auto=format&fit=crop',
      'Dr. Priya Nair': 'https://images.unsplash.com/photo-1551601651-2a8555f1a136?q=80&w=800&auto=format&fit=crop',
      'Dr. Olivia Brooks': 'https://images.unsplash.com/photo-1537368910025-700350fe46c7?q=80&w=800&auto=format&fit=crop',
      'Dr. Daniel Kim': 'https://images.unsplash.com/photo-1612531386530-97286d97c2d2?q=80&w=800&auto=format&fit=crop',
      'Dr. Robert Hayes': 'https://images.unsplash.com/photo-1638202993928-7267aad84c31?q=80&w=800&auto=format&fit=crop',
      'Dr. Amina Yusuf': 'https://images.unsplash.com/photo-1584982751601-97dcc096659c?q=80&w=800&auto=format&fit=crop'
    };
    const PLACEHOLDER_IMG = 'https://images.unsplash.com/photo-1612349317150-e413f6a5b16d?q=80&w=800&auto=format&fit=crop';
    const esc = (s) => String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

    const render = (doctors) => {
      if (!doctors.length) {
        grid.innerHTML = '<div class="no-results show" style="grid-column:1/-1;"><p class="mb-0">No doctors are available at the moment.</p></div>';
        if (resultsNote) resultsNote.textContent = 'Showing 0 of 0 doctors.';
        return;
      }
      grid.innerHTML = doctors.map((d, i) => {
        const name = d.name || 'Doctor';
        const dept = d.department || d.specialization || 'General';
        const qual = d.qualification || dept;
        const exp = d.experience || '-';
        const days = availableDaysText(d.available_days);
        const timing = generateTimingText(d.available_days, d.start_hour, d.end_hour);
        const fee = Number(d.fee || 0);
        const img = DOCTOR_IMAGES[name] || PLACEHOLDER_IMG;
        const delay = (0.05 + (i % 4) * 0.07).toFixed(2);
        return '<article class="doctor-card reveal is-visible" data-name="' + esc(name) + '" data-role="' + esc(qual) + '" data-department="' + esc(dept) + '" style="--delay: ' + delay + 's">' +
          '<div class="doctor-photo"><img src="' + esc(img) + '" alt="' + esc(name) + ', ' + esc(qual) + '" loading="lazy"></div>' +
          '<div class="doctor-info">' +
            '<h3>' + esc(name) + '</h3>' +
            '<p class="doctor-role">' + esc(qual) + '</p>' +
            '<p class="doctor-bio">Providing trusted care in ' + esc(dept.toLowerCase()) + ' with a patient-first approach.</p>' +
            '<div class="doctor-meta">' +
              '<p><strong>Department:</strong> ' + esc(dept) + '</p>' +
              '<p><strong>Experience:</strong> ' + esc(exp) + '</p>' +
              '<p><strong>Available Days:</strong> ' + esc(days) + '</p>' +
              '<p><strong>Timing:</strong> ' + esc(timing) + '</p>' +
              (fee > 0 ? '<p><strong>Fee:</strong> $' + esc(String(fee)) + '</p>' : '') +
            '</div>' +
          '</div>' +
        '</article>';
      }).join('');

      if (typeof grid._applyDoctorFilters === 'function') {
        grid._applyDoctorFilters();
      } else if (resultsNote) {
        resultsNote.textContent = 'Showing ' + doctors.length + ' of ' + doctors.length + ' doctors.';
      }
    };

    (async () => {
      try {
        const res = await fetch('/api/doctors', { credentials: 'same-origin' });
        const data = await res.json();
        const doctors = Array.isArray(data) ? data : (Array.isArray(data && data.doctors) ? data.doctors : []);
        render(doctors);
      } catch (err) {
        grid.innerHTML = '<div class="no-results show" style="grid-column:1/-1;"><p class="mb-0">Unable to load doctors right now. Please refresh the page.</p></div>';
        if (resultsNote) resultsNote.textContent = 'Could not load doctors.';
      }
    })();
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
        if (user.role === 'admin') document.body.classList.add('is-admin');
        if (user.role === 'doctor') document.body.classList.add('is-doctor');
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
    initBookingGuard();
    initDoctorDropdown();
    initAppointmentForm();
    initContactForm();
    initDoctorFilters();
    initDoctorsPage();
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

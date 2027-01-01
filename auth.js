/**
 * Mercy General Hospital - Account forms (Phase 2)
 * Handles client-side validation and submission for signup.html and login.html.
 */
(() => {
  'use strict';

  const qs = (sel, ctx = document) => ctx.querySelector(sel);
  const isValidEmail = (email) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email || '').trim());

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
    form.querySelectorAll('.has-error').forEach((el) => el.classList.remove('has-error'));
    form.querySelectorAll('[data-error-for]').forEach((el) => {
      el.textContent = '';
      el.classList.remove('show');
    });
  };

  const setLoading = (btn, loading) => {
    if (!btn) return;
    const text = qs('.btn-text', btn);
    const defaultText = text ? text.getAttribute('data-default-text') || text.textContent : '';
    if (text && !text.getAttribute('data-default-text')) {
      text.setAttribute('data-default-text', defaultText);
    }
    btn.disabled = loading;
    btn.classList.toggle('is-loading', loading);
    if (text) text.textContent = loading ? 'Please wait...' : text.getAttribute('data-default-text');
  };

  function initSignupForm() {
    const form = qs('#signup-form');
    if (!form) return;

    const statusEl = qs('#signup-status');
    const submitBtn = qs('#signup-submit-btn');

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      setStatus(statusEl, '', '');
      clearFieldErrors(form);

      const field = (id) => (qs('#' + id, form) ? qs('#' + id, form).value.trim() : '');
      const name = field('signup-name');
      const phone = field('signup-phone');
      const email = field('signup-email');
      const password = qs('#signup-password', form) ? qs('#signup-password', form).value : '';
      const confirmPassword = qs('#signup-confirm', form) ? qs('#signup-confirm', form).value : '';

      const errors = {};
      if (name.length < 2) errors['signup-name'] = 'Please enter your full name (at least 2 characters).';
      if (!/^[+\d\s().-]{7,}$/.test(phone)) errors['signup-phone'] = 'Please enter a valid phone number.';
      if (!isValidEmail(email)) errors['signup-email'] = 'Please enter a valid email address.';
      if (password.length < 8) errors['signup-password'] = 'Password must be at least 8 characters long.';
      if (!confirmPassword || confirmPassword !== password) errors['signup-confirm'] = 'Passwords do not match.';

      const keys = Object.keys(errors);
      keys.forEach((key) => setFieldError(form, key, errors[key]));
      if (keys.length) {
        setStatus(statusEl, 'Please correct the highlighted fields and try again.', 'error');
        const first = qs('#' + keys[0], form);
        if (first) first.focus();
        return;
      }

      setLoading(submitBtn, true);
      try {
        const res = await fetch('/api/signup', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify({ name, phone, email, password, confirmPassword })
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.ok) {
          const msg = (data && data.errors && data.errors.join(' ')) || 'Could not create your account. Please try again.';
          setStatus(statusEl, msg, 'error');
          return;
        }
        window.location.href = 'index.html?welcome=1';
      } catch (err) {
        setStatus(statusEl, 'Unable to sign up right now. Please try again.', 'error');
      } finally {
        setLoading(submitBtn, false);
      }
    });
  }

  function initLoginForm() {
    const form = qs('#login-form');
    if (!form) return;

    const statusEl = qs('#login-status');
    const submitBtn = qs('#login-submit-btn');

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      setStatus(statusEl, '', '');
      clearFieldErrors(form);

      const email = qs('#login-email', form) ? qs('#login-email', form).value.trim() : '';
      const password = qs('#login-password', form) ? qs('#login-password', form).value : '';

      const errors = {};
      if (!email) errors['login-email'] = 'Please enter your email or username.';
      if (!password) errors['login-password'] = 'Please enter your password.';

      const keys = Object.keys(errors);
      keys.forEach((key) => setFieldError(form, key, errors[key]));
      if (keys.length) {
        setStatus(statusEl, 'Please correct the highlighted fields and try again.', 'error');
        const first = qs('#' + keys[0], form);
        if (first) first.focus();
        return;
      }

      setLoading(submitBtn, true);
      try {
        const res = await fetch('/api/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify({ email, password })
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.ok) {
          const msg = (data && data.errors && data.errors.join(' ')) || 'Wrong email or password';
          setStatus(statusEl, msg, 'error');
          return;
        }
        const role = String((data.user && data.user.role) || '').toLowerCase();
        if (role === 'doctor') window.location.href = 'doctor.html';
        else if (role === 'admin') window.location.href = 'admin.html';
        else window.location.href = 'dashboard.html';
      } catch (err) {
        setStatus(statusEl, 'Unable to log in right now. Please try again.', 'error');
      } finally {
        setLoading(submitBtn, false);
      }
    });
  }

  function showLoginNotice() {
    const params = new URLSearchParams(window.location.search);
    const message = params.get('message');
    if (!message) return;
    setStatus(qs('#login-status'), message, 'info');
    params.delete('message');
    try {
      history.replaceState(null, '', window.location.pathname + (params.toString() ? '?' + params.toString() : '') + window.location.hash);
    } catch (e) {
      // Ignore history restrictions on non-http pages.
    }
  }

  function init() {
    showLoginNotice();
    initSignupForm();
    initLoginForm();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();

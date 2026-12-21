/* Disclosure behaviour for the prototype header (navigation.md section 2): a "Menu" button on handset and an
   account button with Sign out on desktop. Disclosure pattern (aria-expanded), not role="menu". Local file, no network. */
(function () {
  function bind(button, onChange) {
    var target = document.getElementById(button.getAttribute('aria-controls'));
    function set(open, returnFocus) {
      button.setAttribute('aria-expanded', open ? 'true' : 'false');
      onChange(target, open);
      if (!open && returnFocus) { button.focus(); }
    }
    button.addEventListener('click', function () { set(button.getAttribute('aria-expanded') !== 'true'); });
    (target || button).parentNode.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && button.getAttribute('aria-expanded') === 'true') { set(false, true); }
    });
  }
  document.querySelectorAll('.nav-toggle').forEach(function (b) {
    bind(b, function (t, open) { b.closest('nav').classList.toggle('is-open', open); });
  });
  document.querySelectorAll('.acct-btn').forEach(function (b) {
    bind(b, function (t, open) { if (open) { t.removeAttribute('hidden'); } else { t.setAttribute('hidden', ''); } });
  });
})();

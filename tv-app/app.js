(function () {
  var STORAGE_KEY = 'karaokeServer';
  var DEFAULT_PORT = '3000';
  var CHECK_TIMEOUT_MS = 5000;

  var form = document.getElementById('form');
  var addressInput = document.getElementById('address');
  var connectButton = document.getElementById('connect');
  var status = document.getElementById('status');

  function setStatus(message) {
    status.innerHTML = '';
    status.appendChild(document.createTextNode(message));
  }

  function normalizeAddress(value) {
    var address = String(value || '').replace(/\s+/g, '').replace(/^https?:\/\//i, '').replace(/\/.*$/, '');
    if (!address) return '';
    if (!/:\d+$/.test(address)) address += ':' + DEFAULT_PORT;
    return address;
  }

  function showForm(message) {
    form.className = '';
    setStatus(message || '');
    addressInput.focus();
  }

  function checkServer(address, onResult) {
    var probe = new Image();
    var finished = false;
    function finish(ok) {
      if (finished) return;
      finished = true;
      probe.onload = probe.onerror = null;
      onResult(ok);
    }
    probe.onload = function () { finish(true); };
    probe.onerror = function () { finish(false); };
    setTimeout(function () { finish(false); }, CHECK_TIMEOUT_MS);
    probe.src = 'http://' + address + '/favicon-32.png?t=' + new Date().getTime();
  }

  function connect(address) {
    if (!address) return showForm('Hãy nhập địa chỉ IP của máy tính');
    form.className = 'hidden';
    setStatus('Đang kết nối tới ' + address + '...');
    checkServer(address, function (ok) {
      if (!ok) {
        addressInput.value = address;
        return showForm('Không kết nối được ' + address + '. Kiểm tra app Karaoke trên máy tính đã mở và tivi cùng WiFi.');
      }
      localStorage.setItem(STORAGE_KEY, address);
      window.location.href = 'http://' + address + '/tv';
    });
  }

  connectButton.addEventListener('click', function () {
    connect(normalizeAddress(addressInput.value));
  });

  addressInput.addEventListener('keydown', function (event) {
    if (event.keyCode === 13) connect(normalizeAddress(addressInput.value));
    if (event.keyCode === 40) connectButton.focus();
  });

  connectButton.addEventListener('keydown', function (event) {
    if (event.keyCode === 37 || event.keyCode === 38) addressInput.focus();
  });

  var savedAddress = localStorage.getItem(STORAGE_KEY);
  if (savedAddress) connect(savedAddress);
  else showForm();
})();

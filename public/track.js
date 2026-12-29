// First-party pageview tracking beacon.
//
// Fires twice per page view: once immediately (no duration yet), and again
// when the tab is hidden/closed with the elapsed time. All sends are
// fire-and-forget; keepalive keeps the unload beacon alive.
//
// Serve this at /track.js and include <script src="/track.js" defer></script>
// on every public page. If several apps share an origin, change the
// sessionStorage key below.

(function () {
	function uuid() {
		return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) {
			var r = (Math.random() * 16) | 0;
			return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
		});
	}

	function getSessionId() {
		if (typeof sessionStorage === 'undefined') return '';
		try {
			var id = sessionStorage.getItem('pobuda-session');
			if (!id) {
				id = uuid();
				sessionStorage.setItem('pobuda-session', id);
			}
			return id;
		} catch {
			return '';
		}
	}

	function getDevice() {
		var w = window.innerWidth;
		return w < 768 ? 'mobile' : w < 1024 ? 'tablet' : 'desktop';
	}

	function getBrowser() {
		var ua = navigator.userAgent;
		if (/Edg\//.test(ua)) return 'Edge';
		if (/SamsungBrowser\//.test(ua)) return 'Samsung';
		if (/OPR\/|Opera\//.test(ua)) return 'Opera';
		if (/Chrome\//.test(ua)) return 'Chrome';
		if (/Firefox\//.test(ua)) return 'Firefox';
		if (/Safari\//.test(ua)) return 'Safari';
		return 'Other';
	}

	function getOS() {
		var ua = navigator.userAgent;
		if (/iPhone|iPad|iPod/.test(ua)) return 'iOS';
		if (/Android/.test(ua)) return 'Android';
		if (/CrOS/.test(ua)) return 'ChromeOS';
		if (/Windows/.test(ua)) return 'Windows';
		if (/Macintosh/.test(ua)) return 'macOS';
		if (/Linux/.test(ua)) return 'Linux';
		return 'Other';
	}

	function getLanguage() {
		return (navigator.language || '').split('-')[0].toLowerCase();
	}

	function getScreenSize() {
		return window.screen.width + '×' + window.screen.height;
	}

	function getTimezone() {
		try {
			return Intl.DateTimeFormat().resolvedOptions().timeZone;
		} catch {
			return '';
		}
	}

	function getUtm() {
		var p = new URLSearchParams(window.location.search);
		var out = {};
		var src = p.get('utm_source');
		if (src) out.utm_source = src;
		var med = p.get('utm_medium');
		if (med) out.utm_medium = med;
		var cam = p.get('utm_campaign');
		if (cam) out.utm_campaign = cam;
		return out;
	}

	function send(payload) {
		var body = Object.assign(
			{
				session_id: getSessionId(),
				page: payload.page || window.location.pathname,
				device: getDevice(),
				browser: getBrowser(),
				os: getOS(),
				language: getLanguage(),
				screen: getScreenSize(),
				timezone: getTimezone()
			},
			getUtm(),
			payload
		);
		fetch('/api/track', {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify(body),
			keepalive: true
		}).catch(function () {});
	}

	function pageView(page, referrer, duration) {
		var payload = {
			event_type: 'pageview',
			page: page,
			referrer: referrer !== undefined ? referrer : document.referrer
		};
		if (duration !== undefined) payload.duration = duration;
		send(payload);
	}

	var entryTime = Date.now();
	var currentPath = window.location.pathname;

	pageView(currentPath);

	document.addEventListener('visibilitychange', function () {
		if (document.visibilityState !== 'hidden') return;
		var duration = Math.round((Date.now() - entryTime) / 1000);
		pageView(currentPath, undefined, duration);
	});
})();

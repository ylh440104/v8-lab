// Smoke test: works both in d8 (--allow-natives-syntax) and in a browser page.
var log = (typeof print === 'function') ? print : function (m) { console.log(m); };
var v8ver = (typeof version === 'function')
  ? version()
  : ((typeof navigator !== 'undefined' && navigator.userAgent.match(/Chrome\/[0-9.]+/)) || ['unknown'])[0];
log('[smoke] engine=' + v8ver);
var a = [1, 2, 3, 4];
log('[smoke] array ok=' + (a[1] + a[3]));
if (typeof document !== 'undefined') {
  document.title = 'smoke-ok';
  document.body.appendChild(document.createTextNode(' smoke-ok '));
}

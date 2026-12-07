// Smoke test: proves the pipeline (d8 / chrome) executes our JS.
print('[smoke] v8 version = ' + version());
var a = [1, 2, 3];
print('[smoke] array ok = ' + (a[1] + a[2]));

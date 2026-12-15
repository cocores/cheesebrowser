const q = new URLSearchParams(location.search);
const kind = q.get("kind"), host = q.get("host") || "this site", url = q.get("url") || "";
const T = document.getElementById("t"), D = document.getElementById("d"), R = document.getElementById("retry");

if (kind === "blocked") {
  document.title = "Blocked";
  T.textContent = "This address is blocked";
  D.textContent = `Shield blocks ${host} because it matches the ${q.get("rule") || "block list"} rule. Turn off ad blocking to load it anyway.`;
  R.hidden = true;
} else if (kind === "insecure") {
  document.title = "Not secure";
  T.textContent = "No secure connection";
  D.textContent = `${host} doesn't offer an encrypted (HTTPS) connection, so it was not loaded. Unencrypted pages are never shown.`;
} else {
  document.title = "Can't open page";
  T.textContent = "Can't open this page";
  D.textContent = `${host} didn't respond${q.get("desc") ? ` (${q.get("desc")})` : ""}.`;
}
if (/^https?:\/\//.test(url)) R.href = url;
else R.hidden = true;

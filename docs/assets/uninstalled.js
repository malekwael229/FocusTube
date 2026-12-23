(() => {
  // The version comes after "#", so it is never sent to the site's server.
  const version = new URLSearchParams(location.hash.slice(1)).get("version");
  if (!/^[0-9]{1,4}([.][0-9]{1,4}){1,3}$/.test(version || "")) return;
  document.getElementById("feedback-link").href += `?version=${version}`;
})();

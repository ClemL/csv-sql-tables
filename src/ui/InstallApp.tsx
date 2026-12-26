import { useEffect, useState } from "react";
import { INSTALL_EVENT, installHelp, promptInstall, readInstallStatus } from "./install.ts";

/** Offers the browser's own install dialog when it allows one (public/boot.js keeps the offer), or says where to look. */
export function InstallApp() {
  const [status, setStatus] = useState(() => readInstallStatus(window));
  useEffect(() => {
    const read = () => setStatus(readInstallStatus(window));
    window.addEventListener(INSTALL_EVENT, read);
    return () => window.removeEventListener(INSTALL_EVENT, read);
  }, []);
  return (
    <div className="setting" role="group" aria-labelledby="install-app">
      <h3 id="install-app">Install as an app</h3>
      {status === "available" ? (
        <button
          title="Adds SelectInto to your apps; it opens without the address bar"
          onClick={() => void promptInstall(window).then(setStatus)}
        >
          Install app
        </button>
      ) : (
        <p>
          {status === "installed"
            ? "Running as an installed app."
            : status === "done"
              ? "Installed. Open SelectInto from your app list."
              : installHelp(navigator.userAgent)}
        </p>
      )}
    </div>
  );
}

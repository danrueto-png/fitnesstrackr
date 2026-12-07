import { getInstanceConfig } from "../lib/instance-config";

export function SharedFitnessFooter() {
  const { publicOrigin } = getInstanceConfig();

  return (
    <footer className="card no-print" style={{ marginTop: ".75rem" }}>
      <div className="split-row" style={{ flexWrap: "wrap", gap: ".65rem" }}>
        <p style={{ fontSize: ".82rem", margin: 0 }}>Shared from <strong>FitnessTrackr</strong></p>
        <a href={publicOrigin} referrerPolicy="no-referrer" className="btn-indigo compact download-link-btn">
          About FitnessTrackr
        </a>
      </div>
    </footer>
  );
}

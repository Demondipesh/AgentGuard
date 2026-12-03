import { FileClock } from "lucide-react";

export function ActivityEmptyState() {
  return (
    <section
      className="dashboard-card activity-card"
      id="activity"
      aria-labelledby="activity-title"
    >
      <div className="dashboard-card-top">
        <div className="dashboard-card-heading">
          <div className="dashboard-card-heading-icon">
            <FileClock size={17} strokeWidth={1.7} />
          </div>
          <div>
            <p className="dashboard-card-eyebrow">Monitor</p>
            <h2 id="activity-title">Activity</h2>
          </div>
        </div>
        <span className="activity-sample-notice">No recorded events</span>
      </div>
      <div className="activity-empty-state">
        <div className="activity-empty-icon" aria-hidden="true">
          <FileClock size={20} strokeWidth={1.6} />
        </div>
        <div className="activity-empty-copy">
          <h3>No activity recorded</h3>
          <p>
            AgentGuard does not currently keep an activity log or index
            on-chain events. Local demo profile edits are not recorded as
            activity, and no vault address is configured to provide vault
            events. When vault actions are available, their pending and receipt
            status appears beside the relevant control; this page is not a
            transaction explorer.
          </p>
        </div>
      </div>
    </section>
  );
}

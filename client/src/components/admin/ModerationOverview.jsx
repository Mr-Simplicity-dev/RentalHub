import React from "react";

// Recent Reports only. The Pending Reports / Pending Verifications /
// Fraud Alerts counts already appear as stat cards on the Super Admin
// Overview, so repeating them here duplicated those cards.
const ModerationOverview = ({ reports }) => {
  const pendingReports =
    reports?.filter((r) => r.status === "pending") || [];

  return (
    <div className="space-y-6 animate-fadeIn">
      {/* RECENT REPORTS */}
      <div className="rounded-xl2 border border-soft bg-white shadow-card transition hover:shadow-cardHover">
        <div className="border-b border-soft p-4">
          <h3 className="font-semibold">Recent Reports</h3>
        </div>

        <div className="divide-y">
          {pendingReports.slice(0, 5).map((r) => (
            <div
              key={r.id}
              className="p-4 flex justify-between items-center hover:bg-gray-50"
            >
              <div>
                <p className="font-medium">
                  {r.target_type} #{r.target_id}
                </p>
                <p className="text-sm text-gray-500">{r.reason}</p>
              </div>

              <span className="text-xs bg-yellow-100 text-yellow-700 px-2 py-1 rounded">
                Pending
              </span>
            </div>
          ))}

          {pendingReports.length === 0 && (
            <p className="p-4 text-gray-500 text-sm">No pending reports</p>
          )}
        </div>
      </div>
    </div>
  );
};

export default ModerationOverview;

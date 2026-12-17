import React, { useEffect } from "react";

const LiveModerationQueue = ({
  loadReports,
  loadVerifications,
  loadFraud
}) => {

  useEffect(() => {

    const interval = setInterval(() => {

      loadReports();
      loadVerifications();
      loadFraud();

    }, 10000); // refresh every 10 seconds

    return () => clearInterval(interval);

  }, [loadReports, loadVerifications, loadFraud]);

  // Polling only: the old "Live moderation queue" pill sat above the
  // overview hero and is not part of the approved mockup layout.
  return null;
};

export default LiveModerationQueue;

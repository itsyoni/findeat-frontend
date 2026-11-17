/** @type {import('@bacons/apple-targets/app.plugin').ConfigFunction} */
module.exports = () => ({
  type: "notification-service",
  name: "RpikNotificationService",
  displayName: "Rpik Notification Service",
  bundleIdentifier: ".notification-service",
  deploymentTarget: "16.4",
});

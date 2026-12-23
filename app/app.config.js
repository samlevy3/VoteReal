// Extends app.json. EXPO_BASE_URL is lets a build serve the web app under a sub-path; empty = site root.
module.exports = ({ config }) => ({
  ...config,
  experiments: { ...config.experiments, ...(process.env.EXPO_BASE_URL ? { baseUrl: process.env.EXPO_BASE_URL } : {}) },
});

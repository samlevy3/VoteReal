// Extends app.json. EXPO_BASE_URL is set only by the GitHub Pages build (the site lives under /VoteReal).
module.exports = ({ config }) => ({
  ...config,
  experiments: { ...config.experiments, ...(process.env.EXPO_BASE_URL ? { baseUrl: process.env.EXPO_BASE_URL } : {}) },
});

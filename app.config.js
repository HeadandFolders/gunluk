const app = require('./app.json');

/** Puts OpenRouter config into the app binary. The model id is never written in source. */
module.exports = {
  expo: {
    ...app.expo,
    extra: {
      ...(app.expo.extra ?? {}),
      OPENROUTER_MODEL: process.env.OPENROUTER_MODEL ?? '',
      OPENROUTER_API_KEY: process.env.OPENROUTER_API_KEY ?? '',
    },
  },
};

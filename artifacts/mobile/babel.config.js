module.exports = function (api) {
  api.cache(true);
  return {
    presets: [
      [
        "babel-preset-expo",
        {
          // The preset ships panicThreshold: 'NONE' in production, which
          // silently skips a component the compiler cannot handle instead
          // of reporting it. The Node tests never run the compiler, so
          // nothing else would notice; with every error surfaced, a
          // rejected component fails the bundle — which is what
          // `bundle:check` and the CI step of the same name are for.
          "react-compiler": {
            panicThreshold: "all_errors",
          },
        },
      ],
    ],
  };
};

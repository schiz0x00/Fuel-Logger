module.exports = function (api) {
  api.cache(true);
  return {
    presets: [
      [
        "babel-preset-expo",
        {
          // The preset ships panicThreshold: 'NONE' in production, which
          // silently skips Rules-of-React violations instead of reporting
          // them. This repo has no test suite to catch a bad compile, so
          // surface every error rather than swallowing them.
          "react-compiler": {
            panicThreshold: "all_errors",
          },
        },
      ],
    ],
  };
};

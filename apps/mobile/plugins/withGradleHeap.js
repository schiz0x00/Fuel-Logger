const { withGradleProperties } = require("expo/config-plugins");

/**
 * Gives the Android build a Gradle heap it can finish in.
 *
 * The generated android/gradle.properties asks for 2 GB. That stopped being
 * enough when the home-screen widget brought in @expo/ui, and with it
 * Jetpack Compose: dexing androidx.compose.foundation ran out of heap
 * ("D8: java.lang.OutOfMemoryError: Java heap space") at :app:mergeExtDexDebug
 * after every module had already compiled. The same build passes with 4 GB.
 *
 * android/ is generated and ignored, so the setting cannot be edited there;
 * it has to be applied each time the project is generated, which is what a
 * config plugin is for. expo-build-properties has no option for it.
 */
const JVM_ARGS = "-Xmx4g -XX:MaxMetaspaceSize=1g";

module.exports = function withGradleHeap(config) {
  return withGradleProperties(config, (cfg) => {
    const existing = cfg.modResults.find(
      (item) => item.type === "property" && item.key === "org.gradle.jvmargs",
    );
    if (existing) {
      existing.value = JVM_ARGS;
    } else {
      cfg.modResults.push({
        type: "property",
        key: "org.gradle.jvmargs",
        value: JVM_ARGS,
      });
    }
    return cfg;
  });
};

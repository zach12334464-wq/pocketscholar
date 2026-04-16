const { withGradleProperties, withProjectBuildGradle } = require('@expo/config-plugins');

module.exports = function withLlamaLintFix(config) {
  config = withGradleProperties(config, (config) => {
    const ensureProperty = (type, key, value) => {
      const existing = config.modResults.find((item) => item.type === type && item.key === key);
      if (existing) {
        existing.value = value;
        return;
      }

      config.modResults.push({ type, key, value });
    };

    ensureProperty(
      'property',
      'org.gradle.jvmargs',
      '-Xmx6144m -XX:MaxMetaspaceSize=2048m -XX:+UseG1GC -XX:+HeapDumpOnOutOfMemoryError'
    );
    ensureProperty('property', 'android.lint.abortOnError', 'false');
    ensureProperty('property', 'android.lint.checkReleaseBuilds', 'false');

    return config;
  });

  return withProjectBuildGradle(config, (config) => {
    if (!config.modResults.contents.includes('llama.rn lint fix')) {
      config.modResults.contents += `
// llama.rn lint fix
subprojects { subproject ->
  if (subproject.name == 'llama.rn') {
    subproject.tasks.configureEach { task ->
      if (task.name.contains('lintVital')) {
        task.enabled = false
      }
    }
  }
}
`;
    }
    return config;
  });
};

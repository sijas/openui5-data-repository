sap.ui.define(["sap/ui/core/library"], function (coreLibrary) {
  "use strict";
  /**
   * UI5 Data Repository Library
   *
   * @namespace
   * @name openui5.lib.data
   * @version 1.0.0
   */
  return sap.ui.getCore().initLibrary({
    name: "openui5.lib.data",
    dependencies: ["sap.ui.core"],
    types: [],
    controls: [
      "openui5.lib.data.DataRepository",
      "openui5.lib.data.DataRepositoryHeader"
    ],
    elements: [],
    noLibraryCSS: true,
    version: '${version}'
  });
});

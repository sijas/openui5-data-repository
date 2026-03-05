sap.ui.define(["sap/ui/core/Lib", "sap/ui/core/library"], function (Library, coreLibrary) {
  "use strict";
  /**
   * UI5 Data Repository Library
   *
   * @namespace
   * @name openui5.lib.data
   * @version 1.0.0
   */
  return Library.init({
    name: "openui5.lib.data",
    apiVersion: 2,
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

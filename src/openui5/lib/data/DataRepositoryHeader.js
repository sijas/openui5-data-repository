sap.ui.define(["sap/ui/base/ManagedObject"], function (ManagedObject) {
    'use strict';

    const DataRepositoryHeader = ManagedObject.extend("openui5.lib.data.DataRepositoryHeader", {
        metadata: {
            properties: {
                key: { type: "string", defaultValue: "" },
                value: { type: "string", defaultValue: "" }
            }
        }
    });

    return DataRepositoryHeader;
});
sap.ui.define([
    "sap/ui/core/UIComponent",
    "in/sijas/testapp/model/models",
    "openui5/lib/data/DataRepositoryHeader",
], (UIComponent, models, DataRepositoryHeader) => {
    "use strict";

    return UIComponent.extend("in.sijas.testapp.Component", {
        metadata: {
            manifest: "json",
            interfaces: [
                "sap.ui.core.IAsyncContentCreation"
            ]
        },

        init() {
            // call the base component's init function
            UIComponent.prototype.init.apply(this, arguments);

            // set the device model
            this.setModel(models.createDeviceModel(), "device");
            this.getModel().setAuthorizationHeader(new DataRepositoryHeader({key : "Authorization", value : "<token>"}));
            // enable routing
            this.getRouter().initialize();
        }
    });
});
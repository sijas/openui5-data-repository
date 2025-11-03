sap.ui.define([
    "sap/ui/core/mvc/Controller"
], (Controller) => {
    "use strict";

    return Controller.extend("in.sijas.testapp.controller.Demo", {
        onItemPress : function (oEvent) {
            var oItem = oEvent.getSource();
            var oCtx = oItem.getBindingContext();
            var sPath = oCtx.getPath();

            this.getOwnerComponent().getRouter().navTo("Detail", {
                context: encodeURIComponent(sPath)
            });
        }
    });
});
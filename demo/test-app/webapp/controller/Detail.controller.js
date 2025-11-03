sap.ui.define([
    "sap/ui/core/mvc/Controller"
], (Controller) => {
    "use strict";

    return Controller.extend("in.sijas.testapp.controller.Detail", {
        onInit() {
            var oRouter = this.getOwnerComponent().getRouter();
            oRouter.getRoute("Detail").attachPatternMatched(this._onObjectMatched, this);
        },

        _onObjectMatched(oEvent) {
            const oArgs = oEvent.getParameter("arguments");
            this._bindView(decodeURIComponent(oArgs.context));
        },

        _bindView(sContextPath) {
            const oView = this.getView();
            const oModel = this.getOwnerComponent().getModel(); // or default model

            if (oModel) {
                oView.bindElement({
                    path: sContextPath
                });
            } 
        }
    });
});
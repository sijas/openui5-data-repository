sap.ui.define([
    "sap/ui/core/mvc/Controller","sap/m/MessageBox", "sap/ui/model/json/JSONModel", "sap/m/MessageToast"
], (Controller, MessageBox, JSONModel, MessageToast) => {
    "use strict";

    return Controller.extend("in.sijas.testapp.controller.Detail", {
        onInit() {
            var oRouter = this.getOwnerComponent().getRouter();
            oRouter.getRoute("Detail").attachPatternMatched(this._onObjectMatched, this);
            this.getView().setModel(new JSONModel({
                editEnabled: false
            }), "detail" );
        },

        _onObjectMatched(oEvent) {
            const oArgs = oEvent.getParameter("arguments");
            this._bindView(decodeURIComponent(oArgs.context));
            this.getView().getModel("detail").setProperty("/editEnabled", false);
        },

        _bindView(sContextPath) {
            const oView = this.getView();
            const oModel = this.getOwnerComponent().getModel(); // or default model

            if (oModel) {
                oView.bindElement({
                    path: sContextPath
                });
            }
        },
        onEditPress : function () {
            this.getView().getModel("detail").setProperty("/editEnabled", true);
        },
        onDeletePress: function () {
            var oModel = this.getView().getModel();
            var oContext = this.getView().getBindingContext();
            var sPath = oContext.getPath();
            MessageBox.confirm("Are you sure you want to delete this item?", {
                onClose: function (oAction) {
                    if (oAction !== MessageBox.Action.OK) {
                        throw "Delete cancelled";
                    }
                    oModel.delete(sPath).then(function () {
                        MessageBox.show("Item deleted successfully");
                        this.getOwnerComponent().getRouter().navTo("List", true)
                    }.bind(this)).catch(function (oError) {
                        sap.m.MessageToast.show("Delete failed");
                    });
                }.bind(this)
            });
        },
        onNavBack : function() {
            var oContext = this.getView().getBindingContext(),
                sContextPath = oContext.getPath(),
                oModel = this.getView().getModel();
           
            if (oModel.isItemModified(sContextPath)) {
                MessageBox.confirm("You have unsaved changes. Do you want to discard them and leave?", {
                    onClose: function (oAction) {
                        if (oAction === MessageBox.Action.OK) {
                           // discard changes and navigate back
                           oModel.resetChanges(sContextPath);
                           window.history.back();
                        }
                    }.bind(this)
                });
            } else {
                // No unsaved changes, navigate back directly
                window.history.back();
            }
        },
        onSavePress : function () {
            var oModel = this.getView().getModel(),
                oContext = this.getView().getBindingContext(),
                sPath = oContext.getPath();
            // check if changes exist
            if (!oModel.isItemModified(sPath)) {
                MessageToast.show("No changes to save");
                return;
            }
            oModel.submitChanges().then(function () {
                MessageToast.show("Changes saved successfully");
                this.getView().getModel("detail").setProperty("/editEnabled", false);
            }.bind(this)).catch(function (oError) {
                MessageBox.show("Save failed: " + oError.message);
            });
        }
    });
});
sap.ui.define([
    "sap/ui/core/mvc/Controller",
    "sap/ui/model/json/JSONModel",
    "sap/m/MessageToast"
], (Controller, JSONModel, MessageToast) => {
    "use strict";

    return Controller.extend("in.sijas.testapp.controller.Demo", {
        onItemPress : function (oEvent) {
            var oItem = oEvent.getSource();
            var oCtx = oItem.getBindingContext();
            var sPath = oCtx.getPath();

            this.getOwnerComponent().getRouter().navTo("Detail", {
                context: encodeURIComponent(sPath)
            });
        },
        addUser: function() {
            // Create a fragment that would open a dialog
            var mNewUser = new JSONModel({
                name: "",
                email: "",
                gender: "male",
                status: "active"
            });
            if (!this._oDialog) {
                this._oDialog = sap.ui.xmlfragment("in.sijas.testapp.view.fragment.AddUserDialog", this);
                this.getView().addDependent(this._oDialog);
            }
            this._oDialog.setModel(mNewUser, "newUser");
            this._oDialog.open();
        },
        onAddUserConfirm: function() {
            var oModel = this.getView().getModel(),
                oNewUserModel = this._oDialog.getModel("newUser"),
                oNewUserData = oNewUserModel.getData();
            oModel.create("/users", {
                payload : oNewUserData
            }).then(function () {
                MessageToast.show("User added successfully");
            }).catch(function (oError) {
                MessageToast.show("Failed to add user " + oError.message);
            });
            this._oDialog.close();
        },
        onAddUserCancel: function() {
            this._oDialog.close();
        }
    });
});
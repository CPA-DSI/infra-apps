// src/pages/ProduitLocaux/LocationModal.js

import React, { useState, useEffect, useCallback } from "react";
import { notify } from "../../utils/swal";
import { FaBuilding, FaAlignLeft, FaExclamationTriangle, FaPlus, FaSave } from "react-icons/fa";
import FormItem from "../../components/FormItem/FormItem";
import AppModal from "../../components/AppModal/AppModal";

const OPTIONS_SOCIETE = [
  { value: "RFC", label: "RFC" },
  { value: "CPA", label: "EXPERTS CPA" },
];

const LocationModal = ({ show, handleClose, onSaveSuccess, initialData, existingLocations = [], existingProducts = [] }) => {
  const [formData, setFormData] = useState({
    nom_local: "",
    description: "",
    societe: "",
  });
  const [isLoading, setIsLoading] = useState(false);
  const [uniqueNameError, setUniqueNameError] = useState("");
  const [productNameError, setProductNameError] = useState("");

  const showNotification = (message, type = "success") => {
    notify(message, type);
  };

  useEffect(() => {
    if (initialData) {
      setFormData({
        nom_local: initialData.nom_local || "",
        description: initialData.description || "",
        societe: initialData.societe || "",
      });
    } else {
      setFormData({ nom_local: "", description: "", societe: "" });
    }
    setUniqueNameError("");
    setProductNameError("");
  }, [initialData, show]);

  const checkUniqueName = useCallback((name, excludeId = null) => {
    const normalizedName = name.trim().toLowerCase();
    const locationExists = existingLocations.some((loc) =>
      loc.nom_local?.trim().toLowerCase() === normalizedName &&
      loc.id_local !== excludeId
    );
    
    if (locationExists) {
      throw new Error("Erreur : Ce local existe déjà. Veuillez saisir un nouveau nom de local.");
    }

    // Vérifier si le nom existe déjà dans les produits
    const productExists = existingProducts.some((prod) =>
      prod.nom_produit?.trim().toLowerCase() === normalizedName
    );
    if (productExists) throw new Error("Erreur : Ce nom existe déjà comme nom de produit. Veuillez choisir un autre nom.");
  }, [existingLocations, existingProducts]);

  const handleChange = useCallback((e) => {
    const { name: fieldName, value: fieldValue } = e.target;
    setFormData((prevData) => ({
      ...prevData,
      [fieldName]: fieldValue,
    }));
    if (fieldName === "nom_local") {
      setUniqueNameError("");
      setProductNameError("");
    }
  }, []);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setIsLoading(true);

    try {
      checkUniqueName(formData.nom_local, initialData?.id_local);
      
      // Créer un objet avec les données et l'ID (si modification)
      const dataToSave = {
        ...formData,
        id_local: initialData?.id_local || null
      };
      
      await onSaveSuccess(dataToSave);
      showNotification(initialData ? "Local modifié avec succès !" : "Local ajouté avec succès !", "success");
      handleClose(); // Fermer la modale après un enregistrement réussi

    } catch (err) {
      console.error("Error saving location:", err.response ? err.response.data : err.message);
      showNotification(err.message || "Erreur lors de l'enregistrement.", "error");
      handleClose(); // Fermer la modale en cas d'erreur aussi
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <AppModal
      show={show}
      onClose={handleClose}
      as="form"
      onSubmit={handleSubmit}
      icon={initialData ? <FaBuilding /> : <FaPlus />}
      title={initialData ? "Modifier le Local" : "Ajouter un Local"}
      subtitle="Remplissez les informations ci-dessous"
      footer={
        <>
          <button type="button" onClick={handleClose} className="add-modal-cancel-btn" disabled={isLoading} >
            Annuler
          </button>
          <button type="submit" className="add-modal-submit-btn" disabled={isLoading} >
            <FaSave /> {isLoading ? "Enregistrement..." : initialData ? "Modifier le Local" : "Ajouter le Local"}
          </button>
        </>
      }
    >
      {(uniqueNameError || productNameError) && (
        <p className="add-modal-error prod-modal-error">
          <FaExclamationTriangle aria-hidden="true" /> {uniqueNameError || productNameError}
        </p>
      )}

      <div className="add-modal-form-grid">
        <FormItem label="Nom du local" name="nom_local" type="text" formData={formData} handleChange={handleChange} icon={FaBuilding} />
        <FormItem label="Description" name="description" type="textarea" formData={formData} handleChange={handleChange} icon={FaAlignLeft} />
        {/* Société du local : base du sélecteur RFC / CPA (vide = visible sous « Tous » seulement) */}
        <FormItem label="Société" name="societe" type="select" useNativeSelect options={OPTIONS_SOCIETE} formData={formData} handleChange={handleChange} icon={FaBuilding} required={false} showRequiredMark={false} />
      </div>
    </AppModal>
  );
};

export default LocationModal;

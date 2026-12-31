import { t } from '../i18n/catalog'
import { useMemo, useState, type SyntheticEvent } from 'react'
import { apiClient } from '../api/client'
import {
  EMPTY_CATEGORY_FORM,
  EMPTY_SUBCATEGORY_FORM,
  toEditableCategory,
  toEditableSubcategory,
} from '../app/appHelpers'
import type { Category, CategoryInput, Subcategory, SubcategoryInput } from '../types/domain'

export function useCategoriesController() {
  const [categories, setCategories] = useState<Category[]>([])
  const [isCategoriesLoading, setIsCategoriesLoading] = useState(false)
  const [categoryMessage, setCategoryMessage] = useState('')
  const [categoryError, setCategoryError] = useState('')
  const [categoryForm, setCategoryForm] = useState<CategoryInput>(EMPTY_CATEGORY_FORM)
  const [editingCategoryId, setEditingCategoryId] = useState<number | null>(null)

  const [subcategoryMessage, setSubcategoryMessage] = useState('')
  const [subcategoryError, setSubcategoryError] = useState('')
  const [subcategoryForm, setSubcategoryForm] = useState<SubcategoryInput>(EMPTY_SUBCATEGORY_FORM)
  const [editingSubcategoryId, setEditingSubcategoryId] = useState<number | null>(null)

  const loadCategoriesInternal = async (showError: boolean): Promise<boolean> => {
    setIsCategoriesLoading(true)

    if (showError) {
      setCategoryError('')
    }

    const result = await apiClient.getCategories()

    if (!result.success) {
      if (showError) {
        setCategoryError(result.error ?? t('feedback.categoriesCouldNotBeLoaded'))
      }
      setIsCategoriesLoading(false)
      return false
    }

    setCategories(result.data ?? [])
    setIsCategoriesLoading(false)
    return true
  }

  const loadCategories = async (): Promise<void> => {
    await loadCategoriesInternal(true)
  }

  const categoryOptions = useMemo(() => categories.map((category) => ({ id: category.id, name: category.name })), [categories])
  const selectedSubcategoryCategoryId = subcategoryForm.categoryId === 0 ? (categories[0]?.id ?? 0) : subcategoryForm.categoryId

  const resetCategoryEditor = (): void => {
    setCategoryForm(EMPTY_CATEGORY_FORM)
    setEditingCategoryId(null)
  }

  const resetSubcategoryEditor = (): void => {
    setSubcategoryForm({
      ...EMPTY_SUBCATEGORY_FORM,
      categoryId: categories[0]?.id ?? 0,
    })
    setEditingSubcategoryId(null)
  }

  const startCategoryEdit = (category: Category): void => {
    setEditingCategoryId(category.id)
    setCategoryForm(toEditableCategory(category))
  }

  const startSubcategoryEdit = (subcategory: Subcategory): void => {
    setEditingSubcategoryId(subcategory.id)
    setSubcategoryForm(toEditableSubcategory(subcategory))
  }

  const handleCategorySubmit = async (event: SyntheticEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault()
    setCategoryError('')
    setCategoryMessage('')

    const payload = {
      ...categoryForm,
      name: categoryForm.name.trim(),
    }

    if (editingCategoryId === null) {
      const created = await apiClient.createCategory(payload)
      if (!created.success) {
        setCategoryError(created.error ?? t('feedback.theCategoryCouldNotBeCreated'))
        return
      }

      const reloaded = await loadCategoriesInternal(false)
      setCategoryMessage(
        reloaded
          ? t('feedback.categoryCreatedSuccessfully')
          : t('feedback.categoryCreatedTheListCouldNotBeRefreshed'),
      )
    } else {
      const updated = await apiClient.updateCategory(editingCategoryId, payload)
      if (!updated.success) {
        setCategoryError(updated.error ?? t('feedback.theCategoryCouldNotBeUpdated'))
        return
      }

      const reloaded = await loadCategoriesInternal(false)
      setCategoryMessage(
        reloaded
          ? t('feedback.categoryUpdatedSuccessfully')
          : t('feedback.categoryUpdatedTheListCouldNotBeRefreshed'),
      )
    }

    resetCategoryEditor()
  }

  const handleCategoryDelete = async (id: number): Promise<void> => {
    setCategoryError('')
    setCategoryMessage('')

    const deleted = await apiClient.deleteCategory(id)

    if (!deleted.success) {
      setCategoryError(deleted.error ?? t('feedback.theCategoryCouldNotBeDeleted'))
      return
    }

    const reloaded = await loadCategoriesInternal(false)
    setCategoryMessage(
      reloaded
        ? t('feedback.categoryDeletedSuccessfully')
        : t('feedback.categoryDeletedTheListCouldNotBeRefreshed'),
    )
    if (editingCategoryId === id) {
      resetCategoryEditor()
    }
    if (subcategoryForm.categoryId === id) {
      resetSubcategoryEditor()
    }
  }

  const handleSubcategorySubmit = async (event: SyntheticEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault()
    setSubcategoryError('')
    setSubcategoryMessage('')

    if (subcategoryForm.categoryId < 1) {
      setSubcategoryError(t('feedback.selectAValidCategory'))
      return
    }

    const payload = {
      ...subcategoryForm,
      name: subcategoryForm.name.trim(),
    }

    if (editingSubcategoryId === null) {
      const created = await apiClient.createSubcategory(payload)
      if (!created.success) {
        setSubcategoryError(created.error ?? t('feedback.theSubcategoryCouldNotBeCreated'))
        return
      }

      const reloaded = await loadCategoriesInternal(false)
      setSubcategoryMessage(
        reloaded
          ? t('feedback.subcategoryCreatedSuccessfully')
          : t('feedback.subcategoryCreatedTheListCouldNotBeRefreshed'),
      )
    } else {
      const updated = await apiClient.updateSubcategory(editingSubcategoryId, payload)
      if (!updated.success) {
        setSubcategoryError(updated.error ?? t('feedback.theSubcategoryCouldNotBeUpdated'))
        return
      }

      const reloaded = await loadCategoriesInternal(false)
      setSubcategoryMessage(
        reloaded
          ? t('feedback.subcategoryUpdatedSuccessfully')
          : t('feedback.subcategoryUpdatedTheListCouldNotBeRefreshed'),
      )
    }

    resetSubcategoryEditor()
  }

  const handleSubcategoryDelete = async (id: number): Promise<void> => {
    setSubcategoryError('')
    setSubcategoryMessage('')

    const deleted = await apiClient.deleteSubcategory(id)

    if (!deleted.success) {
      setSubcategoryError(deleted.error ?? t('feedback.theSubcategoryCouldNotBeDeleted'))
      return
    }

    const reloaded = await loadCategoriesInternal(false)
    setSubcategoryMessage(
      reloaded
        ? t('feedback.subcategoryDeletedSuccessfully')
        : t('feedback.subcategoryDeletedTheListCouldNotBeRefreshed'),
    )
    if (editingSubcategoryId === id) {
      resetSubcategoryEditor()
    }
  }

  return {
    categories,
    isCategoriesLoading,
    categoryMessage,
    categoryError,
    categoryForm,
    editingCategoryId,
    subcategoryMessage,
    subcategoryError,
    subcategoryForm,
    editingSubcategoryId,
    categoryOptions,
    selectedSubcategoryCategoryId,
    setCategoryForm,
    setSubcategoryForm,
    loadCategories,
    resetCategoryEditor,
    resetSubcategoryEditor,
    startCategoryEdit,
    startSubcategoryEdit,
    handleCategorySubmit,
    handleCategoryDelete,
    handleSubcategorySubmit,
    handleSubcategoryDelete,
  }
}

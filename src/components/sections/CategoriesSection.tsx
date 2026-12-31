import { t } from '../../i18n/catalog'
import { ActionButton } from '../ActionButton'
import { FormModal } from '../FormModal'
import { useState, type SyntheticEvent } from 'react'
import { getCategoryTypeLabel } from '../../app/appHelpers'
import type {
  Category,
  CategoryInput,
  CategoryType,
  Subcategory,
  SubcategoryInput,
} from '../../types/domain'

type CategoryOption = {
  id: number
  name: string
}

type CategoriesSectionProps = {
  hasConfig: boolean
  categories: Category[]
  isCategoriesLoading: boolean
  categoryForm: CategoryInput
  subcategoryForm: SubcategoryInput
  categoryOptions: CategoryOption[]
  selectedSubcategoryCategoryId: number
  editingCategoryId: number | null
  editingSubcategoryId: number | null
  categoryError: string
  categoryMessage: string
  subcategoryError: string
  subcategoryMessage: string
  onCategoryFormChange: (nextForm: CategoryInput) => void
  onSubcategoryFormChange: (nextForm: SubcategoryInput) => void
  onCategorySubmit: (event: SyntheticEvent<HTMLFormElement>) => void
  onSubcategorySubmit: (event: SyntheticEvent<HTMLFormElement>) => void
  onCategoryReset: () => void
  onSubcategoryReset: () => void
  onReload: () => void
  onEditCategory: (category: Category) => void
  onDeleteCategory: (categoryId: number) => void
  onEditSubcategory: (subcategory: Subcategory) => void
  onDeleteSubcategory: (subcategoryId: number) => void
}

export function CategoriesSection({
  hasConfig,
  categories,
  isCategoriesLoading,
  categoryForm,
  subcategoryForm,
  categoryOptions,
  selectedSubcategoryCategoryId,
  editingCategoryId,
  editingSubcategoryId,
  categoryError,
  categoryMessage,
  subcategoryError,
  subcategoryMessage,
  onCategoryFormChange,
  onSubcategoryFormChange,
  onCategorySubmit,
  onSubcategorySubmit,
  onCategoryReset,
  onSubcategoryReset,
  onReload,
  onEditCategory,
  onDeleteCategory,
  onEditSubcategory,
  onDeleteSubcategory,
}: CategoriesSectionProps) {
  const [isCategoryFormOpen, setIsCategoryFormOpen] = useState(editingCategoryId !== null)
  const [isSubcategoryFormOpen, setIsSubcategoryFormOpen] = useState(editingSubcategoryId !== null)
  const isCategoryFormVisible = isCategoryFormOpen || editingCategoryId !== null
  const isSubcategoryFormVisible = isSubcategoryFormOpen || editingSubcategoryId !== null

  return (
    <section className="card">
      <header className="card__header">
        <h2 className="card__title">{t('common.categoriesAndSubcategories')}</h2>
        <p className="card__subtitle">{t('categories.createEditAndDeleteCategoriesAndTheirSubcategories')}</p>
      </header>

      <div className="category-layout">
        <section className="mini-card">
          <header className="mini-card__header">
            <h3 className="mini-card__title">{t('common.category')}</h3>
            <p className="mini-card__subtitle">{t('categories.setTheMainGroupForExpensesAndIncome')}</p>
          </header>

          <div className="section-toolbar">
            <ActionButton className="button button--primary" type="button" onClick={() => {
              if (editingCategoryId !== null) {
                onCategoryReset()
                setIsCategoryFormOpen(false)
                return
              }
              setIsCategoryFormOpen((value) => !value)
            }}
              icon={isCategoryFormVisible ? 'close' : 'plus'}
              label={isCategoryFormVisible ? t('common.hideForm') : t('common.newCategory')}
            />
            <div className="section-toolbar__spacer" />
            <ActionButton iconOnly className="button button--secondary" type="button" disabled={!hasConfig} onClick={onReload}
              icon="refresh"
              label={t('common.reload')}
            />
          </div>

          {isCategoryFormVisible ? (
            <FormModal title={editingCategoryId === null ? t('common.newCategory') : t('common.editCategory')} onClose={() => { onCategoryReset(); setIsCategoryFormOpen(false) }} error={categoryError} message={categoryMessage}>
              <form className="form-grid" onSubmit={onCategorySubmit}>
                <label className="form-grid__field" htmlFor="categoryName">{t('field.name')}</label>
                <input
                  id="categoryName"
                  className="form-grid__input"
                  type="text"
                  value={categoryForm.name}
                  onChange={(event) => onCategoryFormChange({ ...categoryForm, name: event.target.value })}
                  placeholder={t('common.food')}
                  required
                />

                <label className="form-grid__field" htmlFor="categoryType">{t('field.type')}</label>
                <select
                  id="categoryType"
                  className="form-grid__input"
                  value={categoryForm.type}
                  onChange={(event) => onCategoryFormChange({ ...categoryForm, type: event.target.value as CategoryType })}
                >
                  <option value="expense">{t('common.expense')}</option>
                  <option value="income">{t('common.income')}</option>
                  <option value="both">{t('common.both')}</option>
                </select>

                <div className="form-grid__actions">
                  <ActionButton className="button button--primary" type="submit" disabled={!hasConfig}
                    icon="save"
                    label={editingCategoryId === null ? t('common.createCategory') : t('common.saveChanges')}
                  />
                  <ActionButton iconOnly className="button button--secondary" type="button" onClick={onCategoryReset} icon="reset" label={t('common.clear')} />
                </div>
              </form>
            </FormModal>
          ) : null}

          {categoryError ? <p className="message message--error">{categoryError}</p> : null}
          {categoryMessage ? <p className="message message--success">{categoryMessage}</p> : null}
        </section>

        <section className="mini-card">
          <header className="mini-card__header">
            <h3 className="mini-card__title">{t('common.subcategory')}</h3>
            <p className="mini-card__subtitle">{t('categories.eachSubcategoryBelongsToAnExistingCategory')}</p>
          </header>

          <div className="section-toolbar">
            <ActionButton className="button button--primary" type="button" onClick={() => {
              if (editingSubcategoryId !== null) {
                onSubcategoryReset()
                setIsSubcategoryFormOpen(false)
                return
              }
              setIsSubcategoryFormOpen((value) => !value)
            }}
              icon={isSubcategoryFormVisible ? 'close' : 'plus'}
              label={isSubcategoryFormVisible ? t('common.hideForm') : t('common.newSubcategory')}
            />
            <div className="section-toolbar__spacer" />
            <ActionButton iconOnly className="button button--secondary" type="button" disabled={!hasConfig} onClick={onReload}
              icon="refresh"
              label={t('common.reload')}
            />
          </div>

          {isSubcategoryFormVisible ? (
            <FormModal title={editingSubcategoryId === null ? t('common.newSubcategory') : t('common.editSubcategory')} onClose={() => { onSubcategoryReset(); setIsSubcategoryFormOpen(false) }} error={subcategoryError} message={subcategoryMessage}>
              <form className="form-grid" onSubmit={onSubcategorySubmit}>
                <label className="form-grid__field" htmlFor="subcategoryCategory">{t('common.category')}</label>
                <select
                  id="subcategoryCategory"
                  className="form-grid__input"
                  value={selectedSubcategoryCategoryId}
                  onChange={(event) => onSubcategoryFormChange({ ...subcategoryForm, categoryId: Number(event.target.value) })}
                  required
                >
                  <option value={0}>{t('common.selectACategory')}</option>
                  {categoryOptions.map((category) => (
                    <option key={category.id} value={category.id}>{category.name}</option>
                  ))}
                </select>

                <label className="form-grid__field" htmlFor="subcategoryName">{t('field.name')}</label>
                <input
                  id="subcategoryName"
                  className="form-grid__input"
                  type="text"
                  value={subcategoryForm.name}
                  onChange={(event) => onSubcategoryFormChange({ ...subcategoryForm, name: event.target.value })}
                  placeholder={t('common.groceries')}
                  required
                />

                <label className="form-grid__field" htmlFor="subcategoryIcon">{t('common.iconLucide')}</label>
                <input
                  id="subcategoryIcon"
                  className="form-grid__input"
                  type="text"
                  value={subcategoryForm.iconName}
                  onChange={(event) => onSubcategoryFormChange({ ...subcategoryForm, iconName: event.target.value })}
                  placeholder="ShoppingCart"
                />

                <div className="form-grid__actions">
                  <ActionButton className="button button--primary" type="submit" disabled={!hasConfig || categories.length === 0}
                    icon="save"
                    label={editingSubcategoryId === null ? t('common.createSubcategory') : t('common.saveChanges')}
                  />
                  <ActionButton iconOnly className="button button--secondary" type="button" onClick={onSubcategoryReset} icon="reset" label={t('common.clear')} />
                </div>
              </form>
            </FormModal>
          ) : null}

          {subcategoryError ? <p className="message message--error">{subcategoryError}</p> : null}
          {subcategoryMessage ? <p className="message message--success">{subcategoryMessage}</p> : null}
        </section>
      </div>

      <div className="category-list">
        {isCategoriesLoading ? <p className="card__subtitle">{t('common.loadingCategories')}</p> : null}
        {!isCategoriesLoading && categories.length === 0 ? <p className="card__subtitle">{t('common.noCategoriesRecorded')}</p> : null}

        {!isCategoriesLoading
          ? categories.map((category) => (
            <article key={category.id} className="category-card">
              <header className="category-card__header">
                <div>
                  <h3 className="category-card__title">{category.name}</h3>
                  <p className="category-card__meta">
                    {getCategoryTypeLabel(category.type)} · {category.subcategories.length} {t('common.subcategories')}
                  </p>
                </div>
                <div className="category-card__badges">
                  {category.isSystem ? <span className="badge badge--info">{t('common.system')}</span> : null}
                  {category.canDelete ? <span className="badge badge--success">{t('common.canBeDeleted')}</span> : <span className="badge badge--warning">{t('common.protected')}</span>}
                </div>
              </header>

              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>{t('common.subcategory')}</th>
                      <th>{t('common.icon')}</th>
                      <th>{t('common.actions')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {category.subcategories.length === 0 ? (
                      <tr>
                        <td colSpan={3}>{t('common.noSubcategoriesInThisCategory')}</td>
                      </tr>
                    ) : null}
                    {category.subcategories.map((subcategory) => (
                      <tr key={subcategory.id}>
                        <td>{subcategory.name}</td>
                        <td>{subcategory.iconName ?? '-'}</td>
                        <td>
                          <div className="table__actions">
                            <ActionButton iconOnly className="button button--secondary" type="button" onClick={() => onEditSubcategory(subcategory)}
                              icon="edit"
                              label={t('common.edit')}
                            />
                            <ActionButton iconOnly className="button button--danger" type="button" onClick={() => onDeleteSubcategory(subcategory.id)}
                              icon="trash"
                              label={t('common.delete')}
                            />
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="category-card__actions">
                <ActionButton iconOnly className="button button--secondary" type="button" onClick={() => onEditCategory(category)}
                  icon="edit"
                  label={t('common.editCategory')}
                />
                <ActionButton iconOnly className="button button--danger" type="button" disabled={!category.canDelete} onClick={() => onDeleteCategory(category.id)}
                  icon="trash"
                  label={t('common.deleteCategory')}
                />
              </div>
            </article>
          ))
          : null}
      </div>
    </section>
  )
}

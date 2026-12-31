import type Database from 'better-sqlite3'
import { t } from '../../src/i18n/catalog.js'
import { type DbRow, requireEntity, toBoolean, toNumber } from './database-rows.js'
import { ValidationError } from './errors.js'
import {
  type Input,
  optionalString,
  requiredBoolean,
  requiredEnum,
  requiredInteger,
  requiredString,
} from './validation.js'

const ICON_NAME = /^[A-Za-z][A-Za-z0-9]*$/
const CATEGORY_TYPES = new Set(['expense', 'income', 'both'])

function mapSubcategory(row: DbRow): Record<string, unknown> {
  return {
    id: toNumber(row.id),
    categoryId: toNumber(row.category_id),
    categoryName: row.category_name ?? null,
    name: row.name,
    iconName: row.icon_name ?? null,
    isActive: toBoolean(row.is_active),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

export function validateCategoryLinks(
  db: Database.Database,
  categoryId: number | null,
  subcategoryId: number | null,
): void {
  if (categoryId !== null) {
    const category = db.prepare('SELECT id FROM categories WHERE id = ? AND is_active = 1').get(categoryId)
    if (!category) {
      throw new ValidationError(t('validation.theSelectedCategoryDoesNotExistOrIs'))
    }
  }
  if (subcategoryId !== null) {
    const subcategory = db.prepare(
      'SELECT category_id FROM subcategories WHERE id = ? AND is_active = 1',
    ).get(subcategoryId) as { category_id: number } | undefined
    if (!subcategory || categoryId === null || subcategory.category_id !== categoryId) {
      throw new ValidationError(t('validation.theSubcategoryDoesNotBelongToTheSelected'))
    }
  }
}

function categoryCanDelete(db: Database.Database, id: number): boolean {
  const category = db.prepare('SELECT is_system FROM categories WHERE id = ?').get(id) as { is_system: number } | undefined
  if (!category || category.is_system === 1) {
    return false
  }
  const count = db.prepare(`
    SELECT
      (SELECT COUNT(*) FROM transactions WHERE category_id = ?) +
      (SELECT COUNT(*) FROM subscriptions WHERE category_id = ?) +
      (SELECT COUNT(*) FROM fixed_expenses WHERE category_id = ?) +
      (SELECT COUNT(*) FROM family_expenses WHERE category_id = ?) AS total
  `).get(id, id, id, id) as { total: number }
  return count.total === 0
}

export function listCategories(db: Database.Database): Record<string, unknown>[] {
  const categories = db.prepare('SELECT * FROM categories ORDER BY is_active DESC, name').all() as DbRow[]
  const subcategories = db.prepare(`
    SELECT s.*, c.name AS category_name
    FROM subcategories s JOIN categories c ON c.id = s.category_id
    ORDER BY s.is_active DESC, s.name
  `).all() as DbRow[]
  const byCategory = new Map<number, Record<string, unknown>[]>()
  for (const row of subcategories) {
    const categoryId = toNumber(row.category_id)
    const current = byCategory.get(categoryId) ?? []
    current.push(mapSubcategory(row))
    byCategory.set(categoryId, current)
  }
  return categories.map((row) => ({
    id: toNumber(row.id),
    name: row.name,
    type: row.type,
    isSystem: toBoolean(row.is_system),
    isActive: toBoolean(row.is_active),
    canDelete: categoryCanDelete(db, toNumber(row.id)),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    subcategories: byCategory.get(toNumber(row.id)) ?? [],
  }))
}

export function saveCategory(db: Database.Database, body: Input, id?: number): Record<string, unknown> {
  const name = requiredString(body, 'name', 100)
  const type = requiredEnum(body, 'type', CATEGORY_TYPES)
  const isActive = requiredBoolean(body, 'isActive', true)
  if (id) {
    const existing = requireEntity(db, 'categories', id)
    if (toBoolean(existing.is_system)) {
      throw new ValidationError(t('validation.systemCategoriesCannotBeEdited'))
    }
    db.prepare(`
      UPDATE categories
      SET name = ?, type = ?, is_active = ?, updated_at = datetime('now')
      WHERE id = ?
    `).run(name, type, Number(isActive), id)
  } else {
    const result = db.prepare(`
      INSERT INTO categories (name, type, is_active)
      VALUES (?, ?, ?)
    `).run(name, type, Number(isActive))
    id = Number(result.lastInsertRowid)
  }
  return listCategories(db).find((category) => category.id === id) ?? {}
}

export function deleteCategory(db: Database.Database, id: number): { id: number } {
  requireEntity(db, 'categories', id)
  if (!categoryCanDelete(db, id)) {
    throw new ValidationError(t('validation.theCategoryIsManagedByTheSystemOr'))
  }
  db.prepare('UPDATE categories SET is_active = 0, updated_at = datetime(\'now\') WHERE id = ?').run(id)
  db.prepare('UPDATE subcategories SET is_active = 0, updated_at = datetime(\'now\') WHERE category_id = ?').run(id)
  return { id }
}

export function listSubcategories(db: Database.Database, categoryId?: number): Record<string, unknown>[] {
  const where = categoryId ? 'WHERE s.category_id = ?' : ''
  const rows = db.prepare(`
    SELECT s.*, c.name AS category_name
    FROM subcategories s JOIN categories c ON c.id = s.category_id
    ${where}
    ORDER BY s.is_active DESC, c.name, s.name
  `).all(...(categoryId ? [categoryId] : [])) as DbRow[]
  return rows.map(mapSubcategory)
}

export function saveSubcategory(db: Database.Database, body: Input, id?: number): Record<string, unknown> {
  const categoryId = requiredInteger(body, 'categoryId')
  const category = db.prepare('SELECT id FROM categories WHERE id = ? AND is_active = 1').get(categoryId)
  if (!category) {
    throw new ValidationError(t('validation.theSelectedCategoryDoesNotExistOrIs'))
  }
  const name = requiredString(body, 'name', 100)
  const iconName = optionalString(body, 'iconName', 50)
  const isActive = requiredBoolean(body, 'isActive', true)
  if (iconName && !ICON_NAME.test(iconName)) {
    throw new ValidationError(t('validation.theIconNameAcceptsOnlyLettersAndNumbers'))
  }
  if (id) {
    requireEntity(db, 'subcategories', id)
    db.prepare(`
      UPDATE subcategories
      SET category_id = ?, name = ?, icon_name = ?, is_active = ?, updated_at = datetime('now')
      WHERE id = ?
    `).run(categoryId, name, iconName, Number(isActive), id)
  } else {
    const result = db.prepare(`
      INSERT INTO subcategories (category_id, name, icon_name, is_active)
      VALUES (?, ?, ?, ?)
    `).run(categoryId, name, iconName, Number(isActive))
    id = Number(result.lastInsertRowid)
  }
  return listSubcategories(db).find((subcategory) => subcategory.id === id) ?? {}
}

export function deleteSubcategory(db: Database.Database, id: number): { id: number } {
  requireEntity(db, 'subcategories', id)
  const used = db.prepare(`
    SELECT
      (SELECT COUNT(*) FROM transactions WHERE subcategory_id = ?) +
      (SELECT COUNT(*) FROM subscriptions WHERE subcategory_id = ?) +
      (SELECT COUNT(*) FROM fixed_expenses WHERE subcategory_id = ?) +
      (SELECT COUNT(*) FROM family_expenses WHERE subcategory_id = ?) AS total
  `).get(id, id, id, id) as { total: number }
  if (used.total > 0) {
    throw new ValidationError(t('validation.theSubcategoryHasAssociatedTransactions'))
  }
  db.prepare('UPDATE subcategories SET is_active = 0, updated_at = datetime(\'now\') WHERE id = ?').run(id)
  return { id }
}

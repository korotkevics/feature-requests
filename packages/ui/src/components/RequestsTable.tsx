import React, { useState } from 'react';
import { Button, Form, Table } from 'react-bootstrap';
import type { FeatureRequest, Page } from '../api/featureRequestApi';
import CustomPagination from './CustomPagination';

export type FilterColumn = 'feature' | 'description' | 'feedback' | 'status';

export interface RequestsTableFilters {
  feature: string;
  description: string;
  feedback: string;
  status: string;
}

export const EMPTY_TABLE_FILTERS: RequestsTableFilters = {
  feature: '',
  description: '',
  feedback: '',
  status: '',
};

export interface RequestsTableColumn {
  key: string;
  header?: React.ReactNode;
  headerStyle?: React.CSSProperties;
  headerClassName?: string;
  headerAriaLabel?: string;
  filter?:
    | {
        kind: 'text';
        field: 'feature' | 'description' | 'feedback';
        toggleAriaLabel: string;
        inputAriaLabel: string;
      }
    | {
        kind: 'status';
        field: 'status';
        toggleAriaLabel: string;
        selectAriaLabel: string;
        options: string[];
      };
  isClearColumn?: boolean;
  cellClassName?: string;
  renderCell: (row: FeatureRequest, index: number) => React.ReactNode;
}

export interface RequestsTableProps {
  page: Page<FeatureRequest>;
  columns: RequestsTableColumn[];
  filters: RequestsTableFilters;
  onFilterChange: (field: keyof RequestsTableFilters, value: string) => void;
  onClearFilters: () => void;
  isFiltering: boolean;
  onPageChange: (page: number) => void;
  emptyMessage: string;
  rowProps?: (row: FeatureRequest, index: number) => React.HTMLAttributes<HTMLTableRowElement> & Record<string, unknown>;
  tbodyProps?: React.HTMLAttributes<HTMLTableSectionElement>;
}

/**
 * Shared filterable, paginated table for Active, Staged, and Completed feature requests.
 * Header and filter rows derive from the same `columns` array so column counts always match.
 */
const RequestsTable: React.FC<RequestsTableProps> = ({
  page,
  columns,
  filters,
  onFilterChange,
  onClearFilters,
  isFiltering,
  onPageChange,
  emptyMessage,
  rowProps,
  tbodyProps,
}) => {
  const [openFilter, setOpenFilter] = useState<FilterColumn | null>(null);

  const toggleFilter = (field: FilterColumn) => {
    setOpenFilter((prev) => (prev === field ? null : field));
  };

  return (
    <>
      <Table hover responsive size="sm">
        <thead>
          <tr>
            {columns.map((col) => (
              <th
                key={col.key}
                style={col.headerStyle}
                className={col.headerClassName}
                aria-label={col.headerAriaLabel}
              >
                {col.header}
                {col.filter && (
                  <>
                    {' '}
                    <Button
                      variant="link"
                      size="sm"
                      className="p-0 text-decoration-none"
                      title={
                        col.filter.kind === 'status'
                          ? 'Filter by status (or click a status badge)'
                          : 'Search this column (fuzzy, all pages)'
                      }
                      aria-label={col.filter.toggleAriaLabel}
                      onClick={() => toggleFilter(col.filter!.field)}
                    >
                      {col.filter.kind === 'status' ? '🏷' : '🔍'}
                    </Button>
                  </>
                )}
              </th>
            ))}
          </tr>
          {(openFilter !== null || isFiltering) && (
            <tr>
              {columns.map((col) => {
                if (col.filter?.kind === 'text') {
                  const field = col.filter.field;
                  return (
                    <th key={col.key}>
                      {(openFilter === field || filters[field] !== '') && (
                        <Form.Control
                          size="sm"
                          placeholder="Fuzzy search…"
                          aria-label={col.filter.inputAriaLabel}
                          value={filters[field]}
                          onChange={(e) => onFilterChange(field, e.target.value)}
                        />
                      )}
                    </th>
                  );
                }
                if (col.filter?.kind === 'status') {
                  const options = col.filter.options;
                  return (
                    <th key={col.key}>
                      {(openFilter === 'status' || filters.status !== '') && (
                        <Form.Select
                          size="sm"
                          aria-label={col.filter.selectAriaLabel}
                          value={filters.status}
                          onChange={(e) => onFilterChange('status', e.target.value)}
                        >
                          <option value="">All statuses</option>
                          {options.map((s) => (
                            <option key={s} value={s}>
                              {s.replace('_', ' ')}
                            </option>
                          ))}
                        </Form.Select>
                      )}
                    </th>
                  );
                }
                if (col.isClearColumn) {
                  return (
                    <th key={col.key} className="text-end">
                      {isFiltering && (
                        <Button
                          variant="link"
                          size="sm"
                          className="p-0"
                          onClick={() => {
                            setOpenFilter(null);
                            onClearFilters();
                          }}
                        >
                          Clear
                        </Button>
                      )}
                    </th>
                  );
                }
                return <th key={col.key} />;
              })}
            </tr>
          )}
        </thead>
        <tbody {...tbodyProps}>
          {page.content.map((row, idx) => (
            <tr key={row.id} {...rowProps?.(row, idx)}>
              {columns.map((col) => (
                <td key={col.key} className={col.cellClassName}>
                  {col.renderCell(row, idx)}
                </td>
              ))}
            </tr>
          ))}
          {page.content.length === 0 && (
            <tr>
              <td colSpan={columns.length} className="text-center py-4 text-muted">
                {emptyMessage}
              </td>
            </tr>
          )}
        </tbody>
      </Table>
      <CustomPagination
        currentPage={page.number}
        totalPages={page.totalPages}
        onPageChange={onPageChange}
      />
    </>
  );
};

export default RequestsTable;

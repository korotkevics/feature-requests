import React from 'react';
import { Pagination } from 'react-bootstrap';

interface CustomPaginationProps {
  currentPage: number; // 0-based
  totalPages: number;
  onPageChange: (page: number) => void;
}

const CustomPagination: React.FC<CustomPaginationProps> = ({ currentPage, totalPages, onPageChange }) => {
  if (totalPages <= 1) return null;

  // Rolling window of up to 3 page numbers around the current page:
  // on page 1 -> 1, 2, 3; on page 2 -> 1, 2, 3; on page 4 of 5 -> 3, 4, 5;
  // on the last page -> the final three. Short lists just show what exists.
  const pageNumbers: number[] = [];
  const startPage = Math.max(0, Math.min(currentPage - 1, totalPages - 3));
  const endPage = Math.min(startPage + 2, totalPages - 1);

  for (let i = startPage; i <= endPage; i++) {
    pageNumbers.push(i + 1);
  }

  return (
    <Pagination className="justify-content-center mb-0">
      <Pagination.First 
        onClick={() => onPageChange(0)} 
        disabled={currentPage === 0} 
      />
      <Pagination.Prev 
        onClick={() => onPageChange(Math.max(0, currentPage - 1))} 
        disabled={currentPage === 0} 
      />
      
      {pageNumbers.map(num => (
        <Pagination.Item 
          key={num} 
          active={num === currentPage + 1}
          onClick={() => onPageChange(num - 1)}
        >
          {num}
        </Pagination.Item>
      ))}

      <Pagination.Next 
        onClick={() => onPageChange(Math.min(totalPages - 1, currentPage + 1))} 
        disabled={currentPage >= totalPages - 1} 
      />
      <Pagination.Last 
        onClick={() => onPageChange(totalPages - 1)} 
        disabled={currentPage >= totalPages - 1} 
      />
    </Pagination>
  );
};

export default CustomPagination;

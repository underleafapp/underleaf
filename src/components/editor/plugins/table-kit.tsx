import { htmlTableProperties, htmlRowProperties, htmlCellProperties } from '@/editor/html-node-properties';
'use client';

import {
  TableCellHeaderPlugin,
  TableCellPlugin,
  TablePlugin,
  TableRowPlugin,
} from '@platejs/table/react';

import {
  TableCellElement,
  TableCellHeaderElement,
  TableElement,
  TableRowElement,
} from '@/components/ui/table-node';

export const TableKit = [
  TablePlugin.configure({ parsers: { html: { deserializer: { parse: ({ element }) => htmlTableProperties(element) } } } }).withComponent(TableElement),
  TableRowPlugin.configure({ parsers: { html: { deserializer: { parse: ({ element }) => htmlRowProperties(element) } } } }).withComponent(TableRowElement),
  TableCellPlugin.configure({ node: { dangerouslyAllowAttributes: [] }, parsers: { html: { deserializer: { parse: ({ element }) => htmlCellProperties(element) } } } }).withComponent(TableCellElement),
  TableCellHeaderPlugin.configure({ node: { dangerouslyAllowAttributes: [] }, parsers: { html: { deserializer: { parse: ({ element }) => htmlCellProperties(element) } } } }).withComponent(TableCellHeaderElement),
];

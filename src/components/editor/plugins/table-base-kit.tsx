import { htmlTableProperties, htmlRowProperties, htmlCellProperties } from '@underleaf/document-export/html-node-properties';
import {
  BaseTableCellHeaderPlugin,
  BaseTableCellPlugin,
  BaseTablePlugin,
  BaseTableRowPlugin,
} from '@platejs/table';

import {
  TableCellElementStatic,
  TableCellHeaderElementStatic,
  TableElementStatic,
  TableRowElementStatic,
} from '@underleaf/document-export/table-elements-static';

export const BaseTableKit = [
  BaseTablePlugin.configure({ parsers: { html: { deserializer: { parse: ({ element }) => htmlTableProperties(element) } } } }).withComponent(TableElementStatic),
  BaseTableRowPlugin.configure({ parsers: { html: { deserializer: { parse: ({ element }) => htmlRowProperties(element) } } } }).withComponent(TableRowElementStatic),
  BaseTableCellPlugin.configure({ node: { dangerouslyAllowAttributes: [] }, parsers: { html: { deserializer: { parse: ({ element }) => htmlCellProperties(element) } } } }).withComponent(TableCellElementStatic),
  BaseTableCellHeaderPlugin.configure({ node: { dangerouslyAllowAttributes: [] }, parsers: { html: { deserializer: { parse: ({ element }) => htmlCellProperties(element) } } } }).withComponent(TableCellHeaderElementStatic),
];

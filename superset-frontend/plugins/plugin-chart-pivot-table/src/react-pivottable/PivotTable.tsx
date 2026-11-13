/**
 * Licensed to the Apache Software Foundation (ASF) under one
 * or more contributor license agreements.  See the NOTICE file
 * distributed with this work for additional information
 * regarding copyright ownership.  The ASF licenses this file
 * to you under the Apache License, Version 2.0 (the
 * "License"); you may not use this file except in compliance
 * with the License.  You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing,
 * software distributed under the License is distributed on an
 * "AS IS" BASIS, WITHOUT WARRANTIES OR CONDITIONS OF ANY
 * KIND, either express or implied.  See the License for the
 * specific language governing permissions and limitations
 * under the License.
 */

import { lazy, PureComponent, Suspense } from 'react';
import { Loading } from '@superset-ui/core/components';
import { TableRenderer } from './TableRenderers';
import type { ComponentProps } from 'react';

const S2TableRenderer = lazy(() => import('./S2TableRenderer'));

type PivotTableProps = ComponentProps<typeof TableRenderer> & {
  renderer?: 's2' | 'table';
};

class PivotTable extends PureComponent<PivotTableProps> {
  render() {
    return this.props.renderer === 's2' ? (
      <Suspense fallback={<Loading />}>
        <S2TableRenderer {...this.props} />
      </Suspense>
    ) : (
      <TableRenderer {...this.props} />
    );
  }
}

export default PivotTable;

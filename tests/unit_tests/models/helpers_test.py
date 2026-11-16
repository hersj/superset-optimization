# Licensed to the Apache Software Foundation (ASF) under one
# or more contributor license agreements.  See the NOTICE file
# distributed with this work for additional information
# regarding copyright ownership.  The ASF licenses this file
# to you under the Apache License, Version 2.0 (the
# "License"); you may not use this file except in compliance
# with the License.  You may obtain a copy of the License at
#
#   http://www.apache.org/licenses/LICENSE-2.0
#
# Unless required by applicable law or agreed to in writing,
# software distributed under the License is distributed on an
# "AS IS" BASIS, WITHOUT WARRANTIES OR CONDITIONS OF ANY
# KIND, either express or implied.  See the License for the
# specific language governing permissions and limitations
# under the License.

# pylint: disable=import-outside-toplevel

from __future__ import annotations

from contextlib import contextmanager
from datetime import datetime
from typing import TYPE_CHECKING
from unittest.mock import patch

import pytest
from pytest_mock import MockerFixture
from sqlalchemy import create_engine
from sqlalchemy.orm.session import Session
from sqlalchemy.pool import StaticPool
from sqlalchemy.sql.elements import ColumnElement

from superset.superset_typing import AdhocColumn

if TYPE_CHECKING:
    from superset.models.core import Database


@pytest.fixture
def database(mocker: MockerFixture, session: Session) -> Database:
    from superset.connectors.sqla.models import SqlaTable
    from superset.models.core import Database

    SqlaTable.metadata.create_all(session.get_bind())

    engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    database = Database(database_name="db", sqlalchemy_uri="sqlite://")

    connection = engine.raw_connection()
    connection.execute("CREATE TABLE t (a INTEGER, b TEXT)")
    connection.execute("INSERT INTO t VALUES (1, 'Alice')")
    connection.execute("INSERT INTO t VALUES (NULL, 'Bob')")
    connection.commit()

    # since we're using an in-memory SQLite database, make sure we always
    # return the same engine where the table was created
    @contextmanager
    def mock_get_sqla_engine(catalog=None, schema=None, **kwargs):
        yield engine

    mocker.patch.object(
        database,
        "get_sqla_engine",
        new=mock_get_sqla_engine,
    )

    return database


def test_values_for_column(database: Database) -> None:
    """
    Test the `values_for_column` method.

    NULL values should be returned as `None`, not `np.nan`, since NaN cannot be
    serialized to JSON.
    """
    import numpy as np
    import pandas as pd

    from superset.connectors.sqla.models import SqlaTable, TableColumn

    table = SqlaTable(
        database=database,
        schema=None,
        table_name="t",
        columns=[TableColumn(column_name="a")],
    )

    # Mock pd.read_sql_query to return a dataframe with the expected values
    with patch(
        "pandas.read_sql_query",
        return_value=pd.DataFrame({"column_values": [1, np.nan]}),
    ):
        assert table.values_for_column("a") == [1, None]


def test_values_for_column_with_rls(database: Database) -> None:
    """
    Test the `values_for_column` method with RLS enabled.
    """
    import pandas as pd
    from sqlalchemy.sql.elements import TextClause

    from superset.connectors.sqla.models import SqlaTable, TableColumn

    table = SqlaTable(
        database=database,
        schema=None,
        table_name="t",
        columns=[
            TableColumn(column_name="a"),
        ],
    )

    # Mock RLS filters and pd.read_sql_query
    with (
        patch.object(
            table,
            "get_sqla_row_level_filters",
            return_value=[
                TextClause("a = 1"),
            ],
        ),
        patch(
            "pandas.read_sql_query",
            return_value=pd.DataFrame({"column_values": [1]}),
        ),
    ):
        assert table.values_for_column("a") == [1]


def test_values_for_column_with_rls_no_values(database: Database) -> None:
    """
    Test the `values_for_column` method with RLS enabled and no values.
    """
    import pandas as pd
    from sqlalchemy.sql.elements import TextClause

    from superset.connectors.sqla.models import SqlaTable, TableColumn

    table = SqlaTable(
        database=database,
        schema=None,
        table_name="t",
        columns=[
            TableColumn(column_name="a"),
        ],
    )

    # Mock RLS filters and pd.read_sql_query to return empty dataframe
    with (
        patch.object(
            table,
            "get_sqla_row_level_filters",
            return_value=[
                TextClause("a = 2"),
            ],
        ),
        patch(
            "pandas.read_sql_query",
            return_value=pd.DataFrame({"column_values": []}),
        ),
    ):
        assert table.values_for_column("a") == []


def test_values_for_column_calculated(
    mocker: MockerFixture,
    database: Database,
) -> None:
    """
    Test that calculated columns work.
    """
    import pandas as pd

    from superset.connectors.sqla.models import SqlaTable, TableColumn

    table = SqlaTable(
        database=database,
        schema=None,
        table_name="t",
        columns=[
            TableColumn(
                column_name="starts_with_A",
                expression="CASE WHEN b LIKE 'A%' THEN 'yes' ELSE 'nope' END",
            )
        ],
    )

    # Mock pd.read_sql_query to return expected values for calculated column
    with patch(
        "pandas.read_sql_query",
        return_value=pd.DataFrame({"column_values": ["yes", "nope"]}),
    ):
        assert table.values_for_column("starts_with_A") == ["yes", "nope"]


def test_values_for_column_double_percents(
    mocker: MockerFixture,
    database: Database,
) -> None:
    """
    Test the behavior of `double_percents`.
    """
    import pandas as pd

    from superset.connectors.sqla.models import SqlaTable, TableColumn

    with database.get_sqla_engine() as engine:
        engine.dialect.identifier_preparer._double_percents = "pyformat"

    table = SqlaTable(
        database=database,
        schema=None,
        table_name="t",
        columns=[
            TableColumn(
                column_name="starts_with_A",
                expression="CASE WHEN b LIKE 'A%' THEN 'yes' ELSE 'nope' END",
            )
        ],
    )

    # Mock pd.read_sql_query to capture the SQL and return expected values
    read_sql_mock = mocker.patch(
        "pandas.read_sql_query",
        return_value=pd.DataFrame({"column_values": ["yes", "nope"]}),
    )

    result = table.values_for_column("starts_with_A")

    # Verify the result
    assert result == ["yes", "nope"]

    # Verify read_sql_query was called
    read_sql_mock.assert_called_once()

    # Get the SQL that was passed to read_sql_query
    called_sql = str(read_sql_mock.call_args[1]["sql"])

    # The SQL should have single percents (after replacement)
    assert "LIKE 'A%'" in called_sql
    assert "LIKE 'A%%'" not in called_sql


def test_apply_series_others_grouping(database: Database) -> None:
    """
    Test the `_apply_series_others_grouping` method.

    This method should replace series columns with CASE expressions that
    group remaining series into an "Others" category based on a condition.
    """
    from unittest.mock import Mock

    from superset.connectors.sqla.models import SqlaTable, TableColumn

    # Create a mock table for testing
    table = SqlaTable(
        database=database,
        schema=None,
        table_name="test_table",
        columns=[
            TableColumn(column_name="category", type="TEXT"),
            TableColumn(column_name="metric_col", type="INTEGER"),
            TableColumn(column_name="other_col", type="TEXT"),
        ],
    )

    # Mock SELECT expressions
    category_expr = Mock()
    category_expr.name = "category"
    metric_expr = Mock()
    metric_expr.name = "metric_col"
    other_expr = Mock()
    other_expr.name = "other_col"

    select_exprs = [category_expr, metric_expr, other_expr]

    # Mock GROUP BY columns
    groupby_all_columns = {
        "category": category_expr,
        "other_col": other_expr,
    }

    # Define series columns (only category should be modified)
    groupby_series_columns = {"category": category_expr}

    # Create a condition factory that always returns True
    def always_true_condition(col_name: str, expr) -> bool:
        return True

    # Mock the make_sqla_column_compatible method
    def mock_make_compatible(expr, name=None):
        mock_result = Mock()
        mock_result.name = name
        return mock_result

    with patch.object(
        table, "make_sqla_column_compatible", side_effect=mock_make_compatible
    ):
        # Call the method
        result_select_exprs, result_groupby_columns = (
            table._apply_series_others_grouping(
                select_exprs,
                groupby_all_columns,
                groupby_series_columns,
                always_true_condition,
            )
        )

        # Verify SELECT expressions
        assert len(result_select_exprs) == 3

        # Category (series column) should be replaced with CASE expression
        category_result = result_select_exprs[0]
        assert category_result.name == "category"  # Should be made compatible

        # Metric (non-series column) should remain unchanged
        assert result_select_exprs[1] == metric_expr

        # Other (non-series column) should remain unchanged
        assert result_select_exprs[2] == other_expr

        # Verify GROUP BY columns
        assert len(result_groupby_columns) == 2

        # Category (series column) should be replaced with CASE expression
        assert "category" in result_groupby_columns
        category_groupby_result = result_groupby_columns["category"]
        # After our fix, GROUP BY expressions are NOT wrapped with
        # make_sqla_column_compatible, so it should be a raw CASE expression,
        # not a Mock with .name attribute. Verify it's different from the original
        assert category_groupby_result != category_expr

        # Other (non-series column) should remain unchanged
        assert result_groupby_columns["other_col"] == other_expr


def test_apply_series_others_grouping_with_false_condition(database: Database) -> None:
    """
    Test the `_apply_series_others_grouping` method with a condition that returns False.

    This should result in CASE expressions that always use "Others".
    """
    from unittest.mock import Mock

    from superset.connectors.sqla.models import SqlaTable, TableColumn

    # Create a mock table for testing
    table = SqlaTable(
        database=database,
        schema=None,
        table_name="test_table",
        columns=[TableColumn(column_name="category", type="TEXT")],
    )

    # Mock SELECT expressions
    category_expr = Mock()
    category_expr.name = "category"
    select_exprs = [category_expr]

    # Mock GROUP BY columns
    groupby_all_columns = {"category": category_expr}
    groupby_series_columns = {"category": category_expr}

    # Create a condition factory that always returns False
    def always_false_condition(col_name: str, expr) -> bool:
        return False

    # Mock the make_sqla_column_compatible method
    def mock_make_compatible(expr, name=None):
        mock_result = Mock()
        mock_result.name = name
        return mock_result

    with patch.object(
        table, "make_sqla_column_compatible", side_effect=mock_make_compatible
    ):
        # Call the method
        result_select_exprs, result_groupby_columns = (
            table._apply_series_others_grouping(
                select_exprs,
                groupby_all_columns,
                groupby_series_columns,
                always_false_condition,
            )
        )

        # Verify that the expressions were replaced (we can't test SQL generation
        # in a unit test, but we can verify the structure changed)
        assert len(result_select_exprs) == 1
        assert result_select_exprs[0].name == "category"

        assert len(result_groupby_columns) == 1
        assert "category" in result_groupby_columns
        # GROUP BY expression should be a CASE expression, not the original
        assert result_groupby_columns["category"] != category_expr


def test_apply_series_others_grouping_sql_compilation(database: Database) -> None:
    """
    Test that the `_apply_series_others_grouping` method properly quotes
    the 'Others' literal in both SELECT and GROUP BY clauses.

    This test verifies the fix for the bug where 'Others' was not quoted
    in the GROUP BY clause, causing SQL syntax errors.
    """
    import sqlalchemy as sa

    from superset.connectors.sqla.models import SqlaTable, TableColumn

    # Create a real table instance
    table = SqlaTable(
        database=database,
        schema=None,
        table_name="test_table",
        columns=[
            TableColumn(column_name="name", type="TEXT"),
            TableColumn(column_name="value", type="INTEGER"),
        ],
    )

    # Create real SQLAlchemy expressions
    name_col = sa.column("name")
    value_col = sa.column("value")

    select_exprs = [name_col, value_col]
    groupby_all_columns = {"name": name_col}
    groupby_series_columns = {"name": name_col}

    # Condition factory that checks if a subquery column is not null
    def condition_factory(col_name: str, expr):
        return sa.column("series_limit.name__").is_not(None)

    # Call the method
    result_select_exprs, result_groupby_columns = table._apply_series_others_grouping(
        select_exprs,
        groupby_all_columns,
        groupby_series_columns,
        condition_factory,
    )

    # Get the database dialect from the actual database
    with database.get_sqla_engine() as engine:
        dialect = engine.dialect

        # Test SELECT expression compilation
        select_case_expr = result_select_exprs[0]
        select_sql = str(
            select_case_expr.compile(
                dialect=dialect, compile_kwargs={"literal_binds": True}
            )
        )

        # Test GROUP BY expression compilation
        groupby_case_expr = result_groupby_columns["name"]
        groupby_sql = str(
            groupby_case_expr.compile(
                dialect=dialect, compile_kwargs={"literal_binds": True}
            )
        )

    # Different databases may use different quote characters
    # PostgreSQL/MySQL use single quotes, some might use double quotes
    # The key is that Others should be quoted, not bare

    # Check that 'Others' appears with some form of quotes
    # and not as a bare identifier
    assert " Others " not in select_sql, "Found unquoted 'Others' in SELECT"
    assert " Others " not in groupby_sql, "Found unquoted 'Others' in GROUP BY"

    # Check for common quoting patterns
    has_single_quotes = "'Others'" in select_sql and "'Others'" in groupby_sql
    has_double_quotes = '"Others"' in select_sql and '"Others"' in groupby_sql

    assert has_single_quotes or has_double_quotes, (
        "Others literal should be quoted with either single or double quotes"
    )

    # Verify the structure of the generated SQL
    assert "CASE WHEN" in select_sql
    assert "CASE WHEN" in groupby_sql

    # Check that ELSE is followed by a quoted value
    assert "ELSE " in select_sql
    assert "ELSE " in groupby_sql

    # The key test is that GROUP BY expression doesn't have a label
    # while SELECT might or might not have one depending on the database
    # What matters is that GROUP BY should NOT have label
    assert " AS " not in groupby_sql  # GROUP BY should NOT have label

    # Also verify that if SELECT has a label, it's different from GROUP BY
    if " AS " in select_sql:
        # If labeled, SELECT and GROUP BY should be different
        assert select_sql != groupby_sql


def test_apply_series_others_grouping_no_label_in_groupby(database: Database) -> None:
    """
    Test that GROUP BY expressions don't get wrapped with make_sqla_column_compatible.

    This is a specific test for the bug fix where make_sqla_column_compatible
    was causing issues with literal quoting in GROUP BY clauses.
    """
    from unittest.mock import ANY, call, Mock, patch

    from superset.connectors.sqla.models import SqlaTable, TableColumn

    # Create a table instance
    table = SqlaTable(
        database=database,
        schema=None,
        table_name="test_table",
        columns=[TableColumn(column_name="category", type="TEXT")],
    )

    # Mock expressions
    category_expr = Mock()
    category_expr.name = "category"

    select_exprs = [category_expr]
    groupby_all_columns = {"category": category_expr}
    groupby_series_columns = {"category": category_expr}

    def condition_factory(col_name: str, expr):
        return True

    # Track calls to make_sqla_column_compatible
    with patch.object(
        table, "make_sqla_column_compatible", side_effect=lambda expr, name: expr
    ) as mock_make_compatible:
        result_select_exprs, result_groupby_columns = (
            table._apply_series_others_grouping(
                select_exprs,
                groupby_all_columns,
                groupby_series_columns,
                condition_factory,
            )
        )

        # Verify make_sqla_column_compatible was called for SELECT expressions
        # but NOT for GROUP BY expressions
        calls = mock_make_compatible.call_args_list

        # Should have exactly one call (for the SELECT expression)
        assert len(calls) == 1

        # The call should be for the SELECT expression with the column name
        # Using unittest.mock.ANY to match any CASE expression
        assert calls[0] == call(ANY, "category")

        # Verify the GROUP BY expression was NOT passed through
        # make_sqla_column_compatible - it should be the raw CASE expression
        assert "category" in result_groupby_columns
        # The GROUP BY expression should be different from the SELECT expression
        # because only SELECT gets make_sqla_column_compatible applied


def test_process_orderby_expression_basic(
    mocker: MockerFixture,
    database: Database,
) -> None:
    """
    Test basic ORDER BY expression processing.
    """
    from superset.connectors.sqla.models import SqlaTable

    table = SqlaTable(
        database=database,
        schema=None,
        table_name="t",
    )

    # Mock _process_sql_expression to return a processed SELECT statement
    mocker.patch.object(
        table,
        "_process_sql_expression",
        return_value="SELECT 1 ORDER BY column_name DESC",
    )

    result = table._process_orderby_expression(
        expression="column_name DESC",
        database_id=database.id,
        engine="sqlite",
        schema="",
        template_processor=None,
    )

    assert result == "column_name DESC"


def test_process_orderby_expression_with_case_insensitive_order_by(
    mocker: MockerFixture,
    database: Database,
) -> None:
    """
    Test ORDER BY expression processing with case-insensitive matching.
    """
    from superset.connectors.sqla.models import SqlaTable

    table = SqlaTable(
        database=database,
        schema=None,
        table_name="t",
    )

    # Mock with lowercase "order by"
    mocker.patch.object(
        table,
        "_process_sql_expression",
        return_value="SELECT 1 order by column_name ASC",
    )

    result = table._process_orderby_expression(
        expression="column_name ASC",
        database_id=database.id,
        engine="sqlite",
        schema="",
        template_processor=None,
    )

    assert result == "column_name ASC"


def test_process_orderby_expression_complex(
    mocker: MockerFixture,
    database: Database,
) -> None:
    """
    Test ORDER BY expression with complex expressions.
    """
    from superset.connectors.sqla.models import SqlaTable

    table = SqlaTable(
        database=database,
        schema=None,
        table_name="t",
    )

    complex_orderby = "CASE WHEN status = 'active' THEN 1 ELSE 2 END, name DESC"
    mocker.patch.object(
        table,
        "_process_sql_expression",
        return_value=f"SELECT 1 ORDER BY {complex_orderby}",
    )

    result = table._process_orderby_expression(
        expression=complex_orderby,
        database_id=database.id,
        engine="sqlite",
        schema="",
        template_processor=None,
    )

    assert result == complex_orderby


def test_process_orderby_expression_none(
    mocker: MockerFixture,
    database: Database,
) -> None:
    """
    Test ORDER BY expression processing with None expression.
    """
    from superset.connectors.sqla.models import SqlaTable

    table = SqlaTable(
        database=database,
        schema=None,
        table_name="t",
    )

    # Mock should return None when input is None
    mocker.patch.object(
        table,
        "_process_sql_expression",
        return_value=None,
    )

    result = table._process_orderby_expression(
        expression=None,
        database_id=database.id,
        engine="sqlite",
        schema="",
        template_processor=None,
    )

    assert result is None


def test_process_orderby_expression_empty_string(
    mocker: MockerFixture,
    database: Database,
) -> None:
    """
    Test ORDER BY expression processing with empty string.
    """
    from superset.connectors.sqla.models import SqlaTable

    table = SqlaTable(
        database=database,
        schema=None,
        table_name="t",
    )

    # Mock should return None for empty string
    mocker.patch.object(
        table,
        "_process_sql_expression",
        return_value=None,
    )

    result = table._process_orderby_expression(
        expression="",
        database_id=database.id,
        engine="sqlite",
        schema="",
        template_processor=None,
    )

    assert result is None


def test_process_orderby_expression_strips_whitespace(
    mocker: MockerFixture,
    database: Database,
) -> None:
    """
    Test that ORDER BY expression processing strips leading/trailing whitespace.
    """
    from superset.connectors.sqla.models import SqlaTable

    table = SqlaTable(
        database=database,
        schema=None,
        table_name="t",
    )

    # Mock with extra whitespace after ORDER BY
    mocker.patch.object(
        table,
        "_process_sql_expression",
        return_value="SELECT 1 ORDER BY   column_name DESC   ",
    )

    result = table._process_orderby_expression(
        expression="column_name DESC",
        database_id=database.id,
        engine="sqlite",
        schema="",
        template_processor=None,
    )

    assert result == "column_name DESC"


def test_process_orderby_expression_with_template_processor(
    mocker: MockerFixture,
    database: Database,
) -> None:
    """
    Test ORDER BY expression with template processor.
    """
    from unittest.mock import Mock

    from superset.connectors.sqla.models import SqlaTable

    table = SqlaTable(
        database=database,
        schema=None,
        table_name="t",
    )

    # Create a mock template processor
    template_processor = Mock()

    # Mock the _process_sql_expression to verify it receives the prefixed expression
    mock_process = mocker.patch.object(
        table,
        "_process_sql_expression",
        return_value="SELECT 1 ORDER BY processed_column DESC",
    )

    result = table._process_orderby_expression(
        expression="column_name DESC",
        database_id=database.id,
        engine="sqlite",
        schema="",
        template_processor=template_processor,
    )

    # Verify _process_sql_expression was called with SELECT prefix
    mock_process.assert_called_once()
    call_args = mock_process.call_args[1]
    assert call_args["expression"] == "SELECT 1 ORDER BY column_name DESC"
    assert call_args["template_processor"] is template_processor

    assert result == "processed_column DESC"


def test_process_select_expression_basic(
    mocker: MockerFixture,
    database: Database,
) -> None:
    """
    Test basic SELECT expression processing.
    """
    from superset.connectors.sqla.models import SqlaTable

    table = SqlaTable(
        database=database,
        schema=None,
        table_name="t",
    )

    # Mock _process_sql_expression to return a processed SELECT statement
    mocker.patch.object(
        table,
        "_process_sql_expression",
        return_value="SELECT COUNT(*)",
    )

    result = table._process_select_expression(
        expression="COUNT(*)",
        database_id=database.id,
        engine="sqlite",
        schema="",
        template_processor=None,
    )

    assert result == "COUNT(*)"


def test_process_select_expression_with_case_insensitive_select(
    mocker: MockerFixture,
    database: Database,
) -> None:
    """
    Test SELECT expression processing with case-insensitive matching.
    """
    from superset.connectors.sqla.models import SqlaTable

    table = SqlaTable(
        database=database,
        schema=None,
        table_name="t",
    )

    # Mock with lowercase "select"
    mocker.patch.object(
        table,
        "_process_sql_expression",
        return_value="select column_name",
    )

    result = table._process_select_expression(
        expression="column_name",
        database_id=database.id,
        engine="sqlite",
        schema="",
        template_processor=None,
    )

    assert result == "column_name"


def test_process_select_expression_complex(
    mocker: MockerFixture,
    database: Database,
) -> None:
    """
    Test SELECT expression with complex expressions.
    """
    from superset.connectors.sqla.models import SqlaTable

    table = SqlaTable(
        database=database,
        schema=None,
        table_name="t",
    )

    complex_select = "CASE WHEN status = 'active' THEN 1 ELSE 0 END"
    mocker.patch.object(
        table,
        "_process_sql_expression",
        return_value=f"SELECT {complex_select}",
    )

    result = table._process_select_expression(
        expression=complex_select,
        database_id=database.id,
        engine="sqlite",
        schema="",
        template_processor=None,
    )

    assert result == complex_select


def test_process_select_expression_none(
    mocker: MockerFixture,
    database: Database,
) -> None:
    """
    Test SELECT expression processing with None expression.
    """
    from superset.connectors.sqla.models import SqlaTable

    table = SqlaTable(
        database=database,
        schema=None,
        table_name="t",
    )

    # Mock should return None when input is None
    mocker.patch.object(
        table,
        "_process_sql_expression",
        return_value=None,
    )

    result = table._process_select_expression(
        expression=None,
        database_id=database.id,
        engine="sqlite",
        schema="",
        template_processor=None,
    )

    assert result is None


def test_process_select_expression_empty_string(
    mocker: MockerFixture,
    database: Database,
) -> None:
    """
    Test SELECT expression processing with empty string.
    """
    from superset.connectors.sqla.models import SqlaTable

    table = SqlaTable(
        database=database,
        schema=None,
        table_name="t",
    )

    # Mock should return None for empty string
    mocker.patch.object(
        table,
        "_process_sql_expression",
        return_value=None,
    )

    result = table._process_select_expression(
        expression="",
        database_id=database.id,
        engine="sqlite",
        schema="",
        template_processor=None,
    )

    assert result is None


def test_process_select_expression_strips_whitespace(
    mocker: MockerFixture,
    database: Database,
) -> None:
    """
    Test that SELECT expression processing strips leading/trailing whitespace.
    """
    from superset.connectors.sqla.models import SqlaTable

    table = SqlaTable(
        database=database,
        schema=None,
        table_name="t",
    )

    # Mock with extra whitespace after SELECT
    mocker.patch.object(
        table,
        "_process_sql_expression",
        return_value="SELECT   column_name   ",
    )

    result = table._process_select_expression(
        expression="column_name",
        database_id=database.id,
        engine="sqlite",
        schema="",
        template_processor=None,
    )

    assert result == "column_name"


def test_process_select_expression_with_template_processor(
    mocker: MockerFixture,
    database: Database,
) -> None:
    """
    Test SELECT expression with template processor.
    """
    from unittest.mock import Mock

    from superset.connectors.sqla.models import SqlaTable

    table = SqlaTable(
        database=database,
        schema=None,
        table_name="t",
    )

    # Create a mock template processor
    template_processor = Mock()

    # Mock the _process_sql_expression to verify it receives the prefixed expression
    mock_process = mocker.patch.object(
        table,
        "_process_sql_expression",
        return_value="SELECT processed_expression",
    )

    result = table._process_select_expression(
        expression="some_expression",
        database_id=database.id,
        engine="sqlite",
        schema="",
        template_processor=template_processor,
    )

    # Verify _process_sql_expression was called with SELECT prefix
    mock_process.assert_called_once()
    call_args = mock_process.call_args[1]
    assert call_args["expression"] == "SELECT some_expression"
    assert call_args["template_processor"] is template_processor

    assert result == "processed_expression"


def test_process_select_expression_distinct_column(
    mocker: MockerFixture,
    database: Database,
) -> None:
    """
    Test SELECT expression with DISTINCT keyword (e.g., "distinct owners").

    This test ensures that expressions like "distinct owners" used in adhoc
    metrics or columns are properly parsed and validated.
    """
    from superset.connectors.sqla.models import SqlaTable

    table = SqlaTable(
        database=database,
        schema=None,
        table_name="t",
    )

    # Mock _process_sql_expression to return a processed SELECT with DISTINCT
    mocker.patch.object(
        table,
        "_process_sql_expression",
        return_value="SELECT DISTINCT owners",
    )

    result = table._process_select_expression(
        expression="distinct owners",
        database_id=database.id,
        engine="sqlite",
        schema="",
        template_processor=None,
    )

    assert result == "DISTINCT owners"


def test_process_select_expression_end_to_end(database: Database) -> None:
    """
    End-to-end test that verifies the regex split works with real sqlglot processing.

    This test does NOT mock _process_sql_expression, allowing the full flow
    through sqlglot parsing and validation to ensure the regex extraction works.
    """
    from superset.connectors.sqla.models import SqlaTable

    table = SqlaTable(
        database=database,
        schema=None,
        table_name="t",
    )

    # Test various real-world expressions
    test_cases = [
        # (input, expected_output)
        ("COUNT(*)", "COUNT(*)"),
        ("DISTINCT owners", "DISTINCT owners"),
        ("column_name", "column_name"),
        (
            "CASE WHEN status = 'active' THEN 1 ELSE 0 END",
            "CASE WHEN status = 'active' THEN 1 ELSE 0 END",
        ),
        ("SUM(amount) / COUNT(*)", "SUM(amount) / COUNT(*)"),
        ("UPPER(name)", "UPPER(name)"),
    ]

    for expression, expected in test_cases:
        result = table._process_select_expression(
            expression=expression,
            database_id=database.id,
            engine="sqlite",
            schema="",
            template_processor=None,
        )
        # sqlglot may normalize the SQL slightly, so we check the result exists
        # and doesn't contain the SELECT prefix
        assert result is not None, f"Failed to process: {expression}"
        assert not result.upper().startswith("SELECT"), (
            f"Result still has SELECT prefix: {result}"
        )
        # The result should contain the core expression (case-insensitive check)
        assert expected.replace(" ", "").lower() in result.replace(" ", "").lower(), (
            f"Expected '{expected}' to be in result '{result}' for input '{expression}'"
        )


def test_reapply_query_filters_with_granularity(database: Database) -> None:
    """
    Test that _reapply_query_filters correctly applies filters with granularity.

    When granularity is provided, both time_filters and where_clause_and should
    be combined in the WHERE clause.
    """
    import sqlalchemy as sa

    from superset.connectors.sqla.models import SqlaTable, TableColumn

    table = SqlaTable(
        database=database,
        schema=None,
        table_name="test_table",
        columns=[TableColumn(column_name="value", type="INTEGER")],
    )

    # Create a simple query
    qry = sa.select(sa.column("value"))

    # Create mock filter conditions
    time_filter = sa.column("time_col") >= "2025-01-01"
    where_filter = sa.column("value") > 10

    time_filters = [time_filter]
    where_clause_and = [where_filter]
    having_clause_and: list[ColumnElement] = []

    # Call the method
    result_qry = table._reapply_query_filters(
        qry=qry,
        apply_fetch_values_predicate=False,
        template_processor=None,
        granularity="time_col",
        time_filters=time_filters,
        where_clause_and=where_clause_and,
        having_clause_and=having_clause_and,
    )

    # Compile the query to SQL
    with database.get_sqla_engine() as engine:
        sql = str(
            result_qry.compile(
                dialect=engine.dialect, compile_kwargs={"literal_binds": True}
            )
        )

    # Verify WHERE clause is present
    assert "WHERE" in sql
    # Both filters should be in the query
    assert "time_col" in sql
    assert "value" in sql


def test_reapply_query_filters_without_granularity(database: Database) -> None:
    """
    Test that _reapply_query_filters works correctly without granularity.

    This test verifies the bug fix where time_filters was not initialized
    when granularity is None. The method should handle empty time_filters
    gracefully and only apply where_clause_and.
    """
    import sqlalchemy as sa

    from superset.connectors.sqla.models import SqlaTable, TableColumn

    table = SqlaTable(
        database=database,
        schema=None,
        table_name="test_table",
        columns=[TableColumn(column_name="value", type="INTEGER")],
    )

    # Create a simple query
    qry = sa.select(sa.column("value"))

    # Empty time_filters (as would happen without granularity)
    time_filters: list[ColumnElement] = []
    where_filter = sa.column("value") > 10
    where_clause_and = [where_filter]
    having_clause_and: list[ColumnElement] = []

    # Call the method with granularity=None
    result_qry = table._reapply_query_filters(
        qry=qry,
        apply_fetch_values_predicate=False,
        template_processor=None,
        granularity=None,
        time_filters=time_filters,
        where_clause_and=where_clause_and,
        having_clause_and=having_clause_and,
    )

    # Compile the query to SQL
    with database.get_sqla_engine() as engine:
        sql = str(
            result_qry.compile(
                dialect=engine.dialect, compile_kwargs={"literal_binds": True}
            )
        )

    # Verify WHERE clause is present with the where_filter
    assert "WHERE" in sql
    assert "value" in sql


def test_reapply_query_filters_with_having_clause(database: Database) -> None:
    """
    Test that _reapply_query_filters correctly applies HAVING clause.

    HAVING clauses are used for filtering on aggregated metrics.
    """
    import sqlalchemy as sa

    from superset.connectors.sqla.models import SqlaTable, TableColumn

    table = SqlaTable(
        database=database,
        schema=None,
        table_name="test_table",
        columns=[TableColumn(column_name="value", type="INTEGER")],
    )

    # Create a query with GROUP BY
    qry = sa.select(sa.column("category"), sa.func.sum(sa.column("value"))).group_by(
        sa.column("category")
    )

    # Create HAVING condition
    having_filter = sa.func.sum(sa.column("value")) > 100
    having_clause_and = [having_filter]

    # Call the method
    result_qry = table._reapply_query_filters(
        qry=qry,
        apply_fetch_values_predicate=False,
        template_processor=None,
        granularity=None,
        time_filters=[],
        where_clause_and=[],
        having_clause_and=having_clause_and,
    )

    # Compile the query to SQL
    with database.get_sqla_engine() as engine:
        sql = str(
            result_qry.compile(
                dialect=engine.dialect, compile_kwargs={"literal_binds": True}
            )
        )

    # Verify HAVING clause is present
    assert "HAVING" in sql
    assert "sum" in sql.lower()


def test_reapply_query_filters_with_fetch_values_predicate(database: Database) -> None:
    """
    Test that _reapply_query_filters applies fetch_values_predicate when enabled.

    Fetch values predicate is used for filtering specific column values.
    """
    from unittest.mock import Mock

    import sqlalchemy as sa

    from superset.connectors.sqla.models import SqlaTable, TableColumn

    table = SqlaTable(
        database=database,
        schema=None,
        table_name="test_table",
        columns=[TableColumn(column_name="value", type="INTEGER")],
    )

    # Mock fetch_values_predicate
    fetch_predicate = sa.column("value").in_([1, 2, 3])
    table.fetch_values_predicate = True

    # Mock get_fetch_values_predicate method
    mock_template_processor = Mock()
    with patch.object(
        table, "get_fetch_values_predicate", return_value=fetch_predicate
    ):
        # Create a simple query
        qry = sa.select(sa.column("value"))

        # Call the method with apply_fetch_values_predicate=True
        result_qry = table._reapply_query_filters(
            qry=qry,
            apply_fetch_values_predicate=True,
            template_processor=mock_template_processor,
            granularity=None,
            time_filters=[],
            where_clause_and=[],
            having_clause_and=[],
        )

        # Compile the query to SQL
        with database.get_sqla_engine() as engine:
            sql = str(
                result_qry.compile(
                    dialect=engine.dialect, compile_kwargs={"literal_binds": True}
                )
            )

        # Verify WHERE clause with IN condition is present
        assert "WHERE" in sql
        assert "IN" in sql


def test_reapply_query_filters_with_empty_filters(database: Database) -> None:
    """
    Test that _reapply_query_filters handles empty filter lists gracefully.

    This is an edge case test to ensure the method doesn't fail when
    all filter lists are empty.
    """
    import sqlalchemy as sa

    from superset.connectors.sqla.models import SqlaTable, TableColumn

    table = SqlaTable(
        database=database,
        schema=None,
        table_name="test_table",
        columns=[TableColumn(column_name="value", type="INTEGER")],
    )

    # Create a simple query
    qry = sa.select(sa.column("value"))

    # All empty filter lists
    time_filters: list[ColumnElement] = []
    where_clause_and: list[ColumnElement] = []
    having_clause_and: list[ColumnElement] = []

    # Call the method with empty filters
    result_qry = table._reapply_query_filters(
        qry=qry,
        apply_fetch_values_predicate=False,
        template_processor=None,
        granularity=None,
        time_filters=time_filters,
        where_clause_and=where_clause_and,
        having_clause_and=having_clause_and,
    )

    # Should not raise an error
    # Compile the query to verify it's valid
    with database.get_sqla_engine() as engine:
        sql = str(
            result_qry.compile(
                dialect=engine.dialect, compile_kwargs={"literal_binds": True}
            )
        )

    # Query should be valid without WHERE or HAVING
    assert "SELECT" in sql
    assert "value" in sql


def test_adhoc_column_to_sqla_with_column_reference(database: Database) -> None:
    """
    Test that adhoc_column_to_sqla properly handles column references
    by looking up the column in metadata instead of quoting and processing through
    SQLGlot.

    This tests the fix for column names with spaces being properly handled
    without going through SQLGlot which could misinterpret "column AS alias" patterns.
    """
    from superset.connectors.sqla.models import SqlaTable, TableColumn

    table = SqlaTable(
        table_name="test_table",
        database=database,
        columns=[
            TableColumn(column_name="Customer Name", type="TEXT"),
        ],
    )

    # Test: Column reference with spaces should be found in metadata
    col_with_spaces: AdhocColumn = {
        "sqlExpression": "Customer Name",
        "label": "Customer Name",
        "isColumnReference": True,
    }

    result = table.adhoc_column_to_sqla(col_with_spaces)

    # Should return a valid SQLAlchemy column
    assert result is not None
    result_str = str(result)

    # The column name should be present (may or may not be quoted depending on dialect)
    assert "Customer Name" in result_str or '"Customer Name"' in result_str


def test_adhoc_column_to_sqla_preserves_column_type_for_time_grain(
    database: Database,
) -> None:
    """
    Test that adhoc_column_to_sqla preserves column type info in column references.

    This tests the fix where column references now look up metadata first, preserving
    type information needed for time grain operations. Previously, quoting the column
    name before metadata lookup would cause the column to not be found, resulting in
    NULL type and failing to apply time grain transformations properly.

    The test verifies that:
    1. Column metadata is found by looking up the unquoted column name
    2. The column type (DATE) is preserved when creating the SQLAlchemy column
    3. The get_timestamp_expr method is properly called with the column type info
    """
    from superset.connectors.sqla.models import SqlaTable, TableColumn

    # Create a table with a temporal column
    table = SqlaTable(
        table_name="test_table",
        database=database,
        columns=[
            TableColumn(
                column_name="local_date",
                type="DATE",
                is_dttm=True,
            )
        ],
    )

    # Test with a DATE column reference with time grain
    date_col: AdhocColumn = {
        "sqlExpression": "local_date",
        "label": "local_date",
        "isColumnReference": True,
        "timeGrain": "P1D",  # Daily time grain
        "columnType": "BASE_AXIS",
    }

    # Should not raise ColumnNotFoundException
    result = table.adhoc_column_to_sqla(date_col)

    assert result is not None
    result_str = str(result)

    # Verify the column name is present (may be quoted depending on dialect)
    assert "local_date" in result_str


def test_adhoc_column_to_sqla_with_temporal_column_types(database: Database) -> None:
    """
    Test that adhoc_column_to_sqla correctly handles different temporal column types.

    This verifies that for different temporal types (DATE, DATETIME, TIMESTAMP),
    the column metadata is properly found and the column type is preserved,
    allowing time grain operations to work correctly.
    """
    from superset.connectors.sqla.models import SqlaTable, TableColumn

    # Test different temporal types
    temporal_types = ["DATE", "DATETIME", "TIMESTAMP"]

    for type_name in temporal_types:
        table = SqlaTable(
            table_name="test_table",
            database=database,
            columns=[
                TableColumn(
                    column_name="time_col",
                    type=type_name,
                    is_dttm=True,
                )
            ],
        )

        time_col: AdhocColumn = {
            "sqlExpression": "time_col",
            "label": "time_col",
            "isColumnReference": True,
            "timeGrain": "P1D",
            "columnType": "BASE_AXIS",
        }

        result = table.adhoc_column_to_sqla(time_col)

        assert result is not None
        result_str = str(result)

        # Verify the column name is present
        assert "time_col" in result_str


def test_get_temporal_column_for_filter() -> None:
    """Test _get_temporal_column_for_filter method with multiple strategies."""
    from superset.common.query_object import QueryObject
    from superset.connectors.sqla.models import SqlaTable
    from superset.utils.core import FilterOperator

    # Create a mock SqlaTable with columns
    table = SqlaTable()
    # Test Strategy 1: Use column from existing TEMPORAL_RANGE filter
    query_object = QueryObject(
        datasource=table,
        filters=[
            {
                "col": "date_column",
                "op": FilterOperator.TEMPORAL_RANGE,
                "val": "2024-01-01 : 2024-12-31",
            }
        ],
    )
    result = table._get_temporal_column_for_filter(query_object, None)
    assert result == "date_column"

    # Test Strategy 1 with dict column (sqlExpression)
    query_object = QueryObject(
        datasource=table,
        filters=[
            {
                "col": {"label": "custom_date", "sqlExpression": "DATE(created_at)"},
                "op": FilterOperator.TEMPORAL_RANGE,
                "val": "2024-01-01 : 2024-12-31",
            }
        ],
    )
    result = table._get_temporal_column_for_filter(query_object, None)
    assert result == "custom_date"

    # Test Strategy 2: Use explicitly set granularity
    query_object = QueryObject(
        datasource=table,
        granularity="created_at",
        filters=[],
    )
    result = table._get_temporal_column_for_filter(query_object, None)
    assert result == "created_at"

    # Test Strategy 3: Use x_axis_label if it exists
    query_object = QueryObject(
        datasource=table,
        filters=[],
    )
    result = table._get_temporal_column_for_filter(query_object, "timestamp_col")
    assert result == "timestamp_col"

    # Test no temporal column found
    query_object = QueryObject(
        datasource=table,
        filters=[],
    )
    result = table._get_temporal_column_for_filter(query_object, None)
    assert result is None


def test_adhoc_column_with_spaces_generates_quoted_sql(database: Database) -> None:
    """
    Test that column names with spaces are properly quoted in the generated SQL.

    This verifies that even though we look up columns using unquoted names,
    the final SQL still properly quotes column names that need quoting (like those with
    spaces).
    """

    from superset.connectors.sqla.models import SqlaTable, TableColumn

    table = SqlaTable(
        table_name="test_table",
        database=database,
        columns=[
            TableColumn(column_name="Customer Name", type="TEXT"),
            TableColumn(column_name="Order Total", type="NUMERIC"),
        ],
    )

    # Test column reference with spaces
    col_with_spaces: AdhocColumn = {
        "sqlExpression": "Customer Name",
        "label": "Customer Name",
        "isColumnReference": True,
    }

    result = table.adhoc_column_to_sqla(col_with_spaces)

    # Compile the column to SQL to see how it's rendered
    with database.get_sqla_engine() as engine:
        sql = str(
            result.compile(
                dialect=engine.dialect, compile_kwargs={"literal_binds": True}
            )
        )

    # The SQL should quote the column name (SQLite uses double quotes)
    # Column names with spaces MUST be quoted in SQL
    assert '"Customer Name"' in sql, f"Expected quoted column name in SQL: {sql}"

    # Also test that it works in a query context
    col_numeric: AdhocColumn = {
        "sqlExpression": "Order Total",
        "label": "Order Total",
        "isColumnReference": True,
    }

    result_numeric = table.adhoc_column_to_sqla(col_numeric)

    with database.get_sqla_engine() as engine:
        sql_numeric = str(
            result_numeric.compile(
                dialect=engine.dialect, compile_kwargs={"literal_binds": True}
            )
        )

    assert '"Order Total"' in sql_numeric, (
        f"Expected quoted column name in SQL: {sql_numeric}"
    )


def test_adhoc_column_with_spaces_in_full_query(database: Database) -> None:
    """
    Test that column names with spaces work correctly in a full SELECT query.

    This demonstrates that the fix properly handles column names with spaces
    throughout the entire query generation process, with proper quoting in the final
    SQL.
    """
    import sqlalchemy as sa

    from superset.connectors.sqla.models import SqlaTable, TableColumn

    table = SqlaTable(
        table_name="test_table",
        database=database,
        columns=[
            TableColumn(column_name="Customer Name", type="TEXT"),
            TableColumn(column_name="Order Total", type="NUMERIC"),
        ],
    )

    # Create adhoc columns for both columns with spaces
    customer_col: AdhocColumn = {
        "sqlExpression": "Customer Name",
        "label": "Customer Name",
        "isColumnReference": True,
    }

    order_col: AdhocColumn = {
        "sqlExpression": "Order Total",
        "label": "Order Total",
        "isColumnReference": True,
    }

    # Get SQLAlchemy columns
    customer_sqla = table.adhoc_column_to_sqla(customer_col)
    order_sqla = table.adhoc_column_to_sqla(order_col)

    # Build a full query
    tbl = table.get_sqla_table()
    query = sa.select(customer_sqla, order_sqla).select_from(tbl)

    # Compile to SQL
    with database.get_sqla_engine() as engine:
        sql = str(
            query.compile(
                dialect=engine.dialect, compile_kwargs={"literal_binds": True}
            )
        )

    # Verify both column names are quoted in the final SQL
    assert '"Customer Name"' in sql, f"Customer Name not properly quoted in SQL: {sql}"
    assert '"Order Total"' in sql, f"Order Total not properly quoted in SQL: {sql}"

    # Verify SELECT and FROM clauses are present
    assert "SELECT" in sql
    assert "FROM" in sql


def test_orderby_adhoc_column(database: Database) -> None:
    """
    Test that orderby works with adhoc column labels.

    When orderby contains a string that matches the label of an adhoc column
    in the columns list, it should correctly convert to a SQLAlchemy column
    instead of raising QueryObjectValidationError.
    """
    from superset.connectors.sqla.models import SqlaTable, TableColumn

    table = SqlaTable(
        database=database,
        schema=None,
        table_name="t",
        columns=[
            TableColumn(column_name="a"),
            TableColumn(column_name="b"),
        ],
    )

    # Should not raise QueryObjectValidationError
    result = table.get_sqla_query(
        columns=[
            {"expressionType": "SQL", "label": "custom_col", "sqlExpression": "a + 1"},
            "b",
        ],
        orderby=[("custom_col", False)],  # Order by adhoc column label
        metrics=[],
        extras={},
        filter=[],
        granularity=None,
        is_timeseries=False,
    )
    assert result is not None

    # Verify the SQL contains the expression from the adhoc column
    sql = str(result.sqla_query)
    assert "ORDER BY" in sql.upper()


def test_extras_where_is_parenthesized(
    database: Database,
) -> None:
    """
    Test that extras.where is wrapped in parentheses when composed with other
    filters.

    Without parentheses, an extras.where containing OR operators combined
    with other filters via AND could produce unexpected evaluation order due
    to SQL operator precedence (AND binds tighter than OR). Wrapping in
    parentheses ensures the expression is treated as a single logical unit.
    """
    from unittest.mock import patch

    from sqlalchemy import text as sa_text

    from superset.connectors.sqla.models import SqlaTable, TableColumn

    table = SqlaTable(
        database=database,
        schema=None,
        table_name="t",
        columns=[
            TableColumn(column_name="a", type="INTEGER"),
            TableColumn(column_name="b", type="TEXT"),
        ],
    )

    with (
        patch.object(
            table,
            "get_sqla_row_level_filters",
            return_value=[sa_text("(b = 'restricted')")],
        ),
        patch.object(
            table,
            "_process_select_expression",
            return_value="1 = 1 OR 1 = 1",
        ),
    ):
        sqla_query = table.get_sqla_query(
            columns=["a"],
            extras={"where": "1=1 OR 1=1"},
            is_timeseries=False,
            metrics=[],
        )

        with database.get_sqla_engine() as engine:
            sql = str(
                sqla_query.sqla_query.compile(
                    dialect=engine.dialect,
                    compile_kwargs={"literal_binds": True},
                )
            )

        assert "(1 = 1 OR 1 = 1)" in sql, (
            f"extras.where should be wrapped in parentheses. Generated SQL: {sql}"
        )

        assert "b = 'restricted'" in sql, (
            f"Additional filters should be present in query. Generated SQL: {sql}"
        )


def test_extras_having_is_parenthesized(
    database: Database,
) -> None:
    """
    Test that extras.having is wrapped in parentheses when composed with
    other HAVING filters, to ensure correct evaluation order.
    """
    from unittest.mock import patch

    from superset.connectors.sqla.models import SqlaTable, SqlMetric, TableColumn

    table = SqlaTable(
        database=database,
        schema=None,
        table_name="t",
        columns=[
            TableColumn(column_name="a", type="INTEGER"),
            TableColumn(column_name="b", type="TEXT"),
        ],
        metrics=[
            SqlMetric(metric_name="cnt", expression="COUNT(*)"),
        ],
    )

    with patch.object(
        table,
        "_process_select_expression",
        return_value="COUNT(*) > 0 OR 1 = 1",
    ):
        sqla_query = table.get_sqla_query(
            groupby=["b"],
            metrics=["cnt"],
            extras={"having": "COUNT(*) > 0 OR 1=1"},
            is_timeseries=False,
        )

        with database.get_sqla_engine() as engine:
            sql = str(
                sqla_query.sqla_query.compile(
                    dialect=engine.dialect,
                    compile_kwargs={"literal_binds": True},
                )
            )

        assert "(COUNT(*) > 0 OR 1 = 1)" in sql, (
            f"extras.having should be wrapped in parentheses. Generated SQL: {sql}"
        )


def _run_probe(
    database: Database,
    type_probe_needs_row: bool = False,
) -> str:
    """
    Run adhoc_column_to_sqla with a mocked get_columns_description and
    return the SQL that was passed to it.

    ``type_probe_needs_row`` is patched onto the database's real engine spec
    class so every other method keeps working normally.
    """
    from unittest.mock import patch

    from superset.connectors.sqla.models import SqlaTable, TableColumn

    table = SqlaTable(
        database=database,
        schema=None,
        table_name="t",
        columns=[TableColumn(column_name="a", type="INTEGER")],
    )

    adhoc_col: AdhocColumn = {
        "sqlExpression": "round(a / 50) * 50 / 1000",
        "label": "Duration",
        "columnType": "BASE_AXIS",
        "timeGrain": "P1D",
    }
    captured: list[str] = []

    def fake_get_columns_description(
        db: object,
        catalog: object,
        schema: object,
        sql: str,
    ) -> list[dict[str, object]]:
        captured.append(sql)
        return [
            {
                "column_name": "Duration",
                "name": "Duration",
                "type": "FLOAT",
                "is_dttm": False,
            }
        ]

    spec_cls = database.db_engine_spec
    with (
        patch(
            "superset.connectors.sqla.models.get_columns_description",
            side_effect=fake_get_columns_description,
        ),
        patch.object(spec_cls, "type_probe_needs_row", type_probe_needs_row),
    ):
        result = table.adhoc_column_to_sqla(adhoc_col)

    assert result is not None
    assert len(captured) == 1, "Expected exactly one type-probe query"
    return captured[0]


def test_adhoc_column_type_probe_uses_where_false(database: Database) -> None:
    """
    Most engines populate cursor.description from query-plan metadata, so the
    probe uses WHERE FALSE — zero rows read, no table scan.

    SQLAlchemy renders sa.false() differently per dialect:
      - Most databases:  WHERE false
      - SQLite:          WHERE 0 = 1
    """
    probe_sql = _run_probe(database, type_probe_needs_row=False).lower()

    always_false_patterns = ("where false", "where 0 = 1")
    assert any(p in probe_sql for p in always_false_patterns), (
        f"Probe query should use a WHERE false condition to avoid scanning the "
        f"table, but got: {probe_sql}"
    )
    assert "limit" not in probe_sql, (
        f"WHERE false probe must not contain LIMIT, but got: {probe_sql}"
    )


def test_adhoc_column_type_probe_uses_limit_1_for_row_dependent_engines(
    database: Database,
) -> None:
    """
    Druid and Pinot build cursor.description by inspecting the first returned
    row. WHERE FALSE yields no rows, so description stays None. These engines
    must fall back to LIMIT 1.
    """
    from superset.db_engine_specs.druid import DruidEngineSpec
    from superset.db_engine_specs.pinot import PinotEngineSpec

    for spec_cls in (DruidEngineSpec, PinotEngineSpec):
        assert spec_cls.type_probe_needs_row is True, (
            f"{spec_cls.__name__} must declare type_probe_needs_row = True"
        )

    probe_sql = _run_probe(database, type_probe_needs_row=True).lower()

    assert "limit 1" in probe_sql, (
        f"Row-dependent engines: probe should use LIMIT 1, got: {probe_sql}"
    )
    always_false_patterns = ("where false", "where 0 = 1")
    assert not any(p in probe_sql for p in always_false_patterns), (
        f"Row-dependent engines: probe must NOT use WHERE false, got: {probe_sql}"
    )


def test_filter_by_verbose_name_resolves_to_column(
    database: Database,
) -> None:
    """
    A filter whose "col" value matches a column's verbose_name
    (e.g. the label emitted by "Drill to detail by") must resolve to that
    column and produce a WHERE clause on the underlying column_name.
    """
    from superset.connectors.sqla.models import SqlaTable, TableColumn

    table = SqlaTable(
        database=database,
        schema=None,
        table_name="t",
        columns=[
            TableColumn(
                column_name="country_code",
                verbose_name="Country",
                type="TEXT",
            ),
            TableColumn(column_name="b", type="TEXT"),
        ],
    )

    sqla_query = table.get_sqla_query(
        columns=["b"],
        # Filter uses the verbose label, as "Drill to detail by" does.
        filter=[{"col": "Country", "op": "==", "val": "US"}],
        is_timeseries=False,
        row_limit=10,
    )

    with database.get_sqla_engine() as engine:
        sql = str(
            sqla_query.sqla_query.compile(
                dialect=engine.dialect,
                compile_kwargs={"literal_binds": True},
            )
        )

    # The filter should be translated to a WHERE clause on the real column.
    assert "WHERE" in sql, f"Expected WHERE clause, got SQL: {sql}"
    assert "country_code" in sql, f"Expected filter on 'country_code', got SQL: {sql}"
    assert "'US'" in sql, f"Expected filter value 'US', got SQL: {sql}"


def test_comparison_virtual_dataset_uses_each_query_period_and_keeps_rls(
    database: Database,
):
    from flask import current_app
    from sqlalchemy import text

    from superset.common.query_object import QueryObject
    from superset.connectors.sqla.models import SqlaTable, TableColumn

    current = {
        "col": "event_date",
        "op": "TEMPORAL_RANGE",
        "val": "2026-11-01 : 2026-11-15",
    }
    comparison = {
        "col": "event_date",
        "op": "TEMPORAL_RANGE",
        "val": "2025-10-01 : 2025-10-15",
    }
    with database.get_sqla_engine() as engine:
        engine.execute(
            text(
                "CREATE TABLE comparison_events "
                "(event_date DATETIME, shop TEXT, sales INTEGER)"
            )
        )
        engine.execute(
            text(
                "INSERT INTO comparison_events VALUES "
                "('2026-11-02 00:00:00', 'A', 100), "
                "('2025-10-02 00:00:00', 'A', 20), "
                "('2025-10-02 00:00:00', 'B', 500)"
            )
        )
    table = SqlaTable(
        database=database,
        table_name="comparison_events",
        sql=(
            "SELECT * FROM comparison_events WHERE "
            "{{ get_time_filter('event_date', as_predicate=True) }}"
        ),
        columns=[
            TableColumn(column_name="event_date", type="DATETIME", is_dttm=True),
            TableColumn(column_name="shop", type="TEXT"),
            TableColumn(column_name="sales", type="INTEGER"),
        ],
    )
    with (
        current_app.test_request_context(
            json={"queries": [{"filters": [current]}, {"filters": [comparison]}]}
        ),
        patch(
            "superset.jinja_context.feature_flag_manager.is_feature_enabled",
            return_value=True,
        ),
        patch.object(
            table, "get_sqla_row_level_filters", return_value=[text("shop = 'A'")]
        ),
    ):
        for filter_, expected in [(current, 100), (comparison, 20)]:
            query = table.get_sqla_query(
                columns=[],
                metrics=[
                    {
                        "expressionType": "SQL",
                        "sqlExpression": "SUM(sales)",
                        "label": "sales",
                    }
                ],
                is_timeseries=False,
                filter=[filter_],
            )
            with database.get_sqla_engine() as engine:
                assert engine.execute(query.sqla_query).scalar() == expected

        trend = QueryObject(
            columns=[
                {
                    "sqlExpression": "event_date",
                    "label": "event_date",
                    "expressionType": "SQL",
                    "columnType": "BASE_AXIS",
                    "timeGrain": "P1D",
                    "isColumnReference": True,
                }
            ],
            metrics=[
                {
                    "expressionType": "SQL",
                    "sqlExpression": "SUM(sales)",
                    "label": "sales",
                }
            ],
            granularity="event_date",
            is_timeseries=False,
            row_limit=100,
            filters=[current],
            time_range=current["val"],
            time_offsets=[comparison["val"]],
        )
        trend.validate()
        result = table.get_query_result(trend)
        assert result.df["sales"].tolist() == [100]
        assert result.df[f"sales__{comparison['val']}"].tolist() == [20]

    with (
        current_app.test_request_context(
            json={
                "queries": [
                    {"time_range": current["val"]},
                    {"time_range": comparison["val"]},
                ]
            }
        ),
        patch(
            "superset.jinja_context.feature_flag_manager.is_feature_enabled",
            return_value=True,
        ),
        patch.object(
            table, "get_sqla_row_level_filters", return_value=[text("shop = 'A'")]
        ),
    ):
        query = table.get_sqla_query(
            columns=[],
            metrics=[
                {
                    "expressionType": "SQL",
                    "sqlExpression": "SUM(sales)",
                    "label": "sales",
                }
            ],
            is_timeseries=False,
            granularity="event_date",
            from_dttm=datetime(2025, 10, 1),
            to_dttm=datetime(2025, 10, 15),
        )
        with database.get_sqla_engine() as engine:
            assert engine.execute(query.sqla_query).scalar() == 20


@pytest.mark.parametrize(
    "granularity,include_event_filter",
    [(None, True), ("event_date", True), ("event_date", False)],
)
def test_comparison_query_factory_preserves_independent_date_filters(
    database: Database, granularity: str | None, include_event_filter: bool
):
    from flask import current_app
    from sqlalchemy import text

    from superset.common.query_context_factory import QueryContextFactory
    from superset.connectors.sqla.models import SqlaTable, TableColumn

    with database.get_sqla_engine() as engine:
        engine.execute(
            text(
                "CREATE TABLE comparison_cohort "
                "(event_date DATETIME, cohort_date DATETIME, shop TEXT, sales INTEGER)"
            )
        )
        engine.execute(
            text(
                "INSERT INTO comparison_cohort VALUES "
                "('2026-11-02', '2026-02-01', 'A', 100), "
                "('2025-10-02', '2026-02-01', 'A', 20), "
                "('2025-10-02', '2025-02-01', 'A', 900), "
                "('2025-10-02', '2026-02-01', 'B', 500)"
            )
        )
    table = SqlaTable(
        database=database,
        table_name="comparison_cohort",
        main_dttm_col="cohort_date",
        sql=(
            "SELECT * FROM comparison_cohort WHERE "
            "{{ get_time_filter('event_date', as_predicate=True) }} AND "
            "{{ get_time_filter('cohort_date', as_predicate=True) }}"
        ),
        columns=[
            TableColumn(column_name="event_date", type="DATETIME", is_dttm=True),
            TableColumn(column_name="cohort_date", type="DATETIME", is_dttm=True),
            TableColumn(column_name="shop", type="TEXT"),
            TableColumn(column_name="sales", type="INTEGER"),
        ],
    )
    periods = ["2026-11-01 : 2026-11-15", "2025-10-01 : 2025-10-15"]
    queries = [
        {
            "columns": [],
            "metrics": [
                {
                    "expressionType": "SQL",
                    "sqlExpression": "SUM(sales)",
                    "label": "sales",
                }
            ],
            "is_timeseries": False,
            "granularity": granularity,
            "time_range": period,
            "filters": [
                *(
                    [{"col": "event_date", "op": "TEMPORAL_RANGE", "val": period}]
                    if include_event_filter
                    else []
                ),
                {
                    "col": "cohort_date",
                    "op": "TEMPORAL_RANGE",
                    "val": "2026-01-01 : 2027-01-01",
                },
            ],
        }
        for period in periods
    ]
    with (
        current_app.test_request_context(json={"queries": queries}),
        patch(
            "superset.daos.datasource.DatasourceDAO.get_datasource", return_value=table
        ),
        patch(
            "superset.jinja_context.feature_flag_manager.is_feature_enabled",
            return_value=True,
        ),
        patch.object(
            table, "get_sqla_row_level_filters", return_value=[text("shop = 'A'")]
        ),
    ):
        context = QueryContextFactory().create(
            datasource={"id": 1, "type": "table"}, queries=queries
        )
        for query, expected in zip(context.queries, [100, 20]):
            assert table.get_query_result(query).df["sales"].iloc[0] == expected


def test_point_union_executes_without_gaps_and_keeps_rls(database: Database):
    from sqlalchemy import text

    from superset.common.query_object import QueryObject
    from superset.connectors.sqla.models import SqlaTable, TableColumn
    from superset.exceptions import QueryObjectValidationError
    from superset.utils.core import TIME_COMPARISON
    from superset.utils.selected_time_ranges import PREVIOUS_SELECTED_PERIOD

    with database.get_sqla_engine() as engine:
        engine.execute(
            text(
                "CREATE TABLE point_events (event_date DATETIME, shop TEXT, profit INTEGER)"
            )
        )
        engine.execute(
            text(
                "INSERT INTO point_events VALUES ('2025-04-27 12:00:00', 'A', 10), ('2025-06-01 12:00:00', 'A', 1000), ('2026-07-05 12:00:00', 'A', 20), ('2026-07-05 12:00:00', 'B', 900)"
            )
        )
    table = SqlaTable(
        database=database,
        table_name="point_events",
        columns=[
            TableColumn(column_name="event_date", type="DATETIME", is_dttm=True),
            TableColumn(column_name="shop", type="TEXT"),
            TableColumn(column_name="profit", type="INTEGER"),
        ],
    )
    metric = {
        "expressionType": "SQL",
        "sqlExpression": "SUM(profit)",
        "label": "profit",
    }
    selected = ["2025-04-27 : 2025-05-04", "2026-07-05 : 2026-07-12"]
    with patch.object(
        table, "get_sqla_row_level_filters", return_value=[text("shop = 'A'")]
    ):
        for values, expected in [(selected, 30), ([], None)]:
            query = table.get_sqla_query(
                columns=[],
                metrics=[metric],
                extras={},
                is_timeseries=False,
                filter=[{"col": "event_date", "op": "TEMPORAL_RANGE", "val": values}],
            )
            with database.get_sqla_engine() as engine:
                assert engine.execute(query.sqla_query).scalar() == expected, str(
                    query.sqla_query.compile(compile_kwargs={"literal_binds": True})
                )
        for column, value in [
            ("missing", selected),
            ("shop", selected),
            ("event_date", ["bad"]),
        ]:
            with pytest.raises(QueryObjectValidationError):
                table.get_sqla_query(
                    columns=[],
                    metrics=[metric],
                    extras={},
                    is_timeseries=False,
                    filter=[{"col": column, "op": "TEMPORAL_RANGE", "val": value}],
                )
        # 真正走 datasource 的 query → normalize → offsets → compare，不只检查拼出的SQL。
        previous = TIME_COMPARISON.join(["profit", PREVIOUS_SELECTED_PERIOD])
        comparison = QueryObject(
            columns=[
                {
                    "sqlExpression": "event_date",
                    "label": "event_date",
                    "expressionType": "SQL",
                    "columnType": "BASE_AXIS",
                    "timeGrain": "P1D",
                    "isColumnReference": True,
                }
            ],
            metrics=[metric],
            is_timeseries=False,
            row_limit=100,
            filters=[
                {
                    "col": "event_date",
                    "op": "TEMPORAL_RANGE",
                    "val": ["2025-04-27 : 2025-04-28", "2026-07-05 : 2026-07-06"],
                }
            ],
            time_range="2025-04-27 : 2026-07-06",
            time_offsets=[PREVIOUS_SELECTED_PERIOD],
            post_processing=[
                {
                    "operation": "compare",
                    "options": {
                        "source_columns": ["profit"],
                        "compare_columns": [previous],
                        "compare_type": "percentage",
                    },
                }
            ],
        )
        comparison.validate()
        result = table.get_query_result(comparison)
        assert result.df["profit"].tolist() == [10, 20]
        assert result.df.iloc[1, -1] == 1

@pytest.mark.parametrize("legacy_granularity", [None, "event_date"])
@pytest.mark.parametrize("envelope", [None, "2026-09-01 : 2026-09-04"])
@pytest.mark.parametrize(
    "selected",
    [
        ["2026-09-01 : 2026-09-02", "2026-09-03 : 2026-09-04"],
        [],
    ],
)
def test_point_ranges_survive_query_context_factory(
    database, legacy_granularity, envelope, selected
):
    """复现线上入口：工厂处理后执行 SQL，不得混入中间日期或越过 RLS。"""
    from sqlalchemy import text

    from superset.common.query_context_factory import QueryContextFactory
    from superset.connectors.sqla.models import SqlaTable, TableColumn

    with database.get_sqla_engine() as engine:
        engine.execute(
            text(
                "CREATE TABLE selected_days "
                "(event_date DATETIME, shop TEXT, profit INTEGER)"
            )
        )
        engine.execute(
            text(
                "INSERT INTO selected_days VALUES "
                "('2026-09-01 12:00:00','A',10), "
                "('2026-09-02 12:00:00','A',1000), "
                "('2026-09-03 12:00:00','A',20), "
                "('2026-09-03 12:00:00','B',900)"
            )
        )
    table = SqlaTable(
        database=database,
        table_name="selected_days",
        columns=[
            TableColumn(column_name="event_date", type="DATETIME", is_dttm=True),
            TableColumn(column_name="shop", type="TEXT"),
            TableColumn(column_name="profit", type="INTEGER"),
        ],
    )
    payload = dict(
        columns=["event_date"],
        metrics=[
            {"expressionType": "SQL", "sqlExpression": "SUM(profit)", "label": "profit"}
        ],
        granularity=legacy_granularity,
        time_range=envelope,
        filters=[
            {"col": "event_date", "op": "TEMPORAL_RANGE", "val": selected},
            {"col": "event_date", "op": "TEMPORAL_RANGE", "val": "No filter"},
        ],
    )
    with (
        patch(
            "superset.daos.datasource.DatasourceDAO.get_datasource", return_value=table
        ),
        patch.object(
            table, "get_sqla_row_level_filters", return_value=[text("shop = 'A'")]
        ),
    ):
        context = QueryContextFactory().create(
            datasource={"id": 1, "type": "table"},
            queries=[payload],
            form_data={"x_axis": "event_date"},
        )
        query = context.queries[0]
        result = table.get_query_result(query)
        assert result.df["profit"].tolist() == ([10, 20] if selected else [])
        assert query.filter == [
            {"col": "event_date", "op": "TEMPORAL_RANGE", "val": selected}
        ]

@pytest.mark.parametrize("form_limit", [1, "1"])
def test_personal_pivot_sort_executes_original_ratio_and_keeps_other_columns(
    database, form_limit
):
    from types import SimpleNamespace

    from flask import current_app
    from sqlalchemy import text

    from superset.common.personal_sort_query import prepare_personal_sort
    from superset.common.query_object import QueryObject
    from superset.connectors.sqla.models import SqlaTable, TableColumn

    with database.get_sqla_engine() as engine:
        engine.execute(
            text(
                "CREATE TABLE personal_sales (sku TEXT, country TEXT, shop TEXT, "
                "sales FLOAT, profit FLOAT)"
            )
        )
        engine.execute(
            text(
                "INSERT INTO personal_sales VALUES "
                "('sku-a','US','allowed',100,10), "
                "('sku-a','CA','allowed',100,190), "
                "('sku-b','US','allowed',100,40), "
                "('sku-b','CA','allowed',900,10), "
                "('private','US','denied',1,9999)"
            )
        )
    table = SqlaTable(
        database=database,
        table_name="personal_sales",
        columns=[
            TableColumn(
                column_name=name,
                type="TEXT" if name in ("sku", "country", "shop") else "FLOAT",
            )
            for name in ("sku", "country", "shop", "sales", "profit")
        ],
    )
    ratio = {
        "expressionType": "SQL",
        "sqlExpression": "SUM(profit) * 1.0 / NULLIF(SUM(sales),0)",
        "label": "margin",
        "optionName": "margin-id",
    }
    form = {
        "viz_type": "pivot_table_v2",
        "metrics": [ratio],
        "groupbyRows": ["sku"],
        "groupbyColumns": ["country"],
        "row_limit": form_limit,
        "personal_sort": {
            "mode": "metric",
            "field": "margin-id",
            "direction": "desc",
            "columnValues": ["US"],
        },
    }
    query = QueryObject(columns=["sku", "country"], metrics=[ratio], row_limit=1)
    calls = []

    def execute(candidate, force_cached):
        calls.append(candidate)
        result = table.get_query_result(candidate)
        assert result.error_message is None
        return {"df": result.df}

    processor = SimpleNamespace(
        _query_context=SimpleNamespace(form_data=form, queries=[query]),
        _personal_sort_candidates={},
        get_df_payload=execute,
    )
    with (
        patch.object(
            table, "get_sqla_row_level_filters", return_value=[text("shop = 'allowed'")]
        ),
        patch.dict(current_app.config, SQL_MAX_ROW=100),
    ):
        order = prepare_personal_sort(processor, query, False)
        assert order == {"columns": ["sku"], "values": [["sku-b"]]}
        result = table.get_query_result(query)
    assert result.error_message is None
    assert result.df["sku"].tolist() == ["sku-b", "sku-b"]
    assert result.df["country"].tolist() == ["CA", "US"]
    assert result.df["margin"].tolist() == pytest.approx([10 / 900, 0.4])
    assert len(calls) == 1

@pytest.fixture
def personal_history_case(database):
    from datetime import datetime
    from types import SimpleNamespace

    from sqlalchemy import text

    from superset.common.query_object import QueryObject
    from superset.connectors.sqla.models import SqlaTable, TableColumn

    with database.get_sqla_engine() as engine:
        engine.execute(
            text(
                "CREATE TABLE cohort_history (event_date DATE, order_date DATE, "
                "department TEXT, country TEXT, shop TEXT, profit FLOAT)"
            )
        )
        engine.execute(
            text(
                "INSERT INTO cohort_history VALUES "
                "('2026-09-01','2026-01-01','A','US','allowed',4),"
                "('2026-10-01','2026-01-01','A','US','allowed',3),"
                "('2026-11-01','2026-01-01','A','US','allowed',10),"
                "('2026-04-01','2026-01-01','A','US','allowed',99),"
                "('2026-05-01','2026-01-01','A','US','allowed',6),"
                "('2026-11-01','2026-01-01','private','US','denied',999)"
            )
        )
    table = SqlaTable(
        database=database,
        table_name="cohort_history",
        columns=[
            TableColumn(
                column_name=name,
                type="DATE"
                if name.endswith("date")
                else "FLOAT"
                if name == "profit"
                else "TEXT",
                is_dttm=name.endswith("date"),
            )
            for name in (
                "event_date",
                "order_date",
                "department",
                "country",
                "shop",
                "profit",
            )
        ],
    )
    axes = [
        {
            "label": name,
            "sqlExpression": name,
            "expressionType": "SQL",
            "columnType": "BASE_AXIS",
            "timeGrain": "P1M",
        }
        for name in ("event_date", "order_date")
    ]
    metric = {
        "expressionType": "SQL",
        "sqlExpression": "SUM(profit)",
        "label": "profit",
    }
    form = {
        "viz_type": "pivot_table_v2",
        "groupbyRows": [*axes, "department"],
        "groupbyColumns": ["country"],
        "metrics": [metric],
        "row_limit": 1,
        "personal_sort": {"mode": "metric", "field": "profit", "direction": "desc"},
    }
    query = QueryObject(
        columns=[*axes, "department", "country"],
        metrics=[metric],
        granularity="event_date",
        extras={"time_grain_sqla": "P1M"},
        row_limit=1,
        from_dttm=datetime(2026, 10, 1),
        to_dttm=datetime(2026, 12, 1),
        time_range="2026-10-01 : 2026-12-01",
        filters=[
            {
                "col": "event_date",
                "op": "TEMPORAL_RANGE",
                "val": "2026-10-01 : 2026-12-01",
            },
            {"col": "order_date", "op": "==", "val": "2026-01-01"},
        ],
    )

    def execute(candidate, force_cached):
        result = table.get_query_result(candidate)
        assert result.error_message is None
        return {"df": result.df}

    processor = SimpleNamespace(
        _qc_datasource=table,
        _query_context=SimpleNamespace(form_data=form, queries=[query]),
        _personal_sort_candidates={},
        get_df_payload=execute,
    )
    with patch.object(
        table, "get_sqla_row_level_filters", return_value=[text("shop = 'allowed'")]
    ):
        yield table, query, processor

def test_personal_date_cohort_legacy_offset_maps_current_bucket_before_sql(
    personal_history_case,
):
    from superset.common.personal_sort_query import prepare_personal_sort
    from superset.utils.core import TIME_COMPARISON

    table, query, processor = personal_history_case
    query.time_offsets = ["1 month ago"]
    order = prepare_personal_sort(processor, query, False)
    result = table.get_query_result(query)
    assert result.error_message is None
    print("COHORT_SQL", result.query)
    print("COHORT_BIND", query.personal_sort)
    assert result.df["profit"].tolist() == [10], (
        result.query,
        query.personal_sort,
        [
            [type(v).__name__ for v in row]
            for row in query.personal_sort["cohort_values"]
        ],
    )
    assert result.df[TIME_COMPARISON.join(["profit", "1 month ago"])].tolist() == [3], (
        result.query
    )
    assert str(order["values"][0][0]).startswith("2026-11-01")
    assert str(order["values"][0][1]).startswith("2026-01-01")
    assert str(query.personal_sort["cohort_values"][0][0]).startswith("2026-11-01")

def test_personal_date_cohort_custom_pivot_queries_bind_distinct_period_buckets(
    personal_history_case,
):
    from copy import deepcopy
    from datetime import datetime

    from superset.common.personal_sort_query import prepare_personal_sort

    table, current, processor = personal_history_case
    comparison = deepcopy(current)
    comparison.from_dttm, comparison.to_dttm = (
        datetime(2026, 4, 1),
        datetime(2026, 6, 1),
    )
    comparison.time_range = "2026-04-01 : 2026-06-01"
    comparison.filter[0]["val"] = comparison.time_range
    processor._query_context.queries = [current, comparison]
    order = prepare_personal_sort(processor, current, False)
    assert prepare_personal_sort(processor, comparison, False) == order
    result = table.get_query_result(comparison)
    assert result.error_message is None
    print("COHORT_SQL", result.query)
    print("COHORT_BIND", comparison.personal_sort)
    assert result.df["profit"].tolist() == [6], (
        result.query,
        comparison.personal_sort,
        [
            [type(v).__name__ for v in row]
            for row in comparison.personal_sort["cohort_values"]
        ],
    )
    assert str(result.df["event_date"].iloc[0]).startswith("2026-05-01")
    assert str(result.df["order_date"].iloc[0]).startswith("2026-01-01")
    assert str(comparison.personal_sort["cohort_values"][0][0]).startswith("2026-05-01")
    assert str(current.personal_sort["cohort_values"][0][0]).startswith("2026-11-01")
    assert str(order["values"][0][0]).startswith("2026-11-01")

@pytest.mark.parametrize("grain", ["P1D", "P1M"])
def test_personal_date_cohort_real_base_axis_compiles_postgres(database, grain):
    from datetime import date

    from sqlalchemy.dialects import postgresql

    from superset.connectors.sqla.models import SqlaTable, TableColumn

    table = SqlaTable(
        database=database,
        table_name="cohort_axis",
        columns=[
            TableColumn(column_name="earliest_ship_date", type="DATE", is_dttm=True),
            TableColumn(column_name="department", type="TEXT"),
            TableColumn(column_name="profit", type="FLOAT"),
        ],
    )
    axis = {
        "label": "earliest_ship_date",
        "timeGrain": grain,
        "columnType": "BASE_AXIS",
        "sqlExpression": "earliest_ship_date",
        "expressionType": "SQL",
    }
    result = table.get_sqla_query(
        columns=[axis, "department"],
        metrics=[
            {"expressionType": "SQL", "sqlExpression": "SUM(profit)", "label": "profit"}
        ],
        extras={},
        is_timeseries=False,
        personal_sort={
            "mode": "metric",
            "field": "profit",
            "direction": "asc",
            "cohort_columns": [axis, "department"],
            "cohort_values": [[date(2026, 10, 7), "A"], [date(2026, 10, 8), "B"]],
        },
    )
    sql = str(
        result.sqla_query.compile(
            dialect=postgresql.dialect(), compile_kwargs={"literal_binds": True}
        )
    )
    assert "2026-10-07" in sql
    assert "2026-10-08" in sql

@pytest.mark.parametrize(
    "selected,shop_a,expected",
    [
        (["2026-01-12 : 2026-01-13", "2026-01-10 : 2026-01-11"], 10, [(40,)]),
        (
            [
                "2026-01-10 : 2026-01-11",
                "2026-01-10 : 2026-01-11",
                "2026-01-12 : 2026-01-13",
            ],
            10,
            [(40,)],
        ),
        ([], 10, []),
        (["2026-01-10 : 2026-01-11", "2026-01-12 : 2026-01-13"], 9, []),
    ],
)
@pytest.mark.parametrize("placeholder_first", [False, True])
def test_selected_day_growth_keeps_gaps_rls_and_thresholds(
    database, selected, shop_a, expected, placeholder_first
):
    from datetime import datetime
    from pathlib import Path
    from runpy import run_path

    from sqlalchemy import text

    from superset.connectors.sqla.models import SqlaTable, TableColumn
    from superset.utils import json

    with database.get_sqla_engine() as engine:
        engine.raw_connection().create_function("btrim", 1, lambda value: value.strip())
        engine.execute(
            text(
                "CREATE TABLE growth (earliest_ship_date DATETIME, shop TEXT, "
                "kk_sku TEXT, shipped_num INTEGER)"
            )
        )
        engine.execute(
            text(
                "INSERT INTO growth VALUES "
                "('2026-01-08 00:00:00','A','sku',:previous),"
                "('2026-01-09 00:00:00','A','sku',:previous),"
                "('2026-01-10 00:00:00','A','sku',30),"
                "('2026-01-11 00:00:00','A','sku',10000),"
                "('2026-01-12 00:00:00','A','sku',30),"
                "('2026-01-10 00:00:00','B','sku',9000)"
            ),
            {"previous": shop_a},
        )
    table = SqlaTable(
        database=database,
        table_name="growth",
        columns=[
            TableColumn(
                column_name="earliest_ship_date", type="DATETIME", is_dttm=True
            ),
            TableColumn(column_name="shop", type="TEXT"),
            TableColumn(column_name="kk_sku", type="TEXT"),
            TableColumn(column_name="shipped_num", type="INTEGER"),
        ],
    )
    # Migration leaves continuous SQL verbatim; this query exercises its point branch.
    old = {
        "metrics": [
            {
                "label": "销量增量",
                "expressionType": "SQL",
                "sqlExpression": "get_time_filter metric",
            }
        ],
        "adhoc_filters": [
            {
                "expressionType": "SQL",
                "clause": clause,
                "sqlExpression": "get_time_filter " + clause,
            }
            for clause in ["WHERE", "HAVING"]
        ],
    }
    runner = (
        Path(__file__).parents[3] / "deploy/selected-time-calendar/update_metrics.py"
    )
    params, _ = run_path(str(runner))["rewrite"](774, json.dumps(old), "{}")
    params = json.loads(params)
    from superset.common.query_context_factory import QueryContextFactory

    filters = [
        {"col": "earliest_ship_date", "op": "TEMPORAL_RANGE", "val": selected},
        {"col": "earliest_ship_date", "op": "TEMPORAL_RANGE", "val": "No filter"},
    ]
    if placeholder_first:
        filters.reverse()
    with patch(
        "superset.daos.datasource.DatasourceDAO.get_datasource", return_value=table
    ):
        context = QueryContextFactory().create(
            datasource={"id": 1, "type": "table"},
            queries=[
                {
                    "columns": [],
                    "metrics": params["metrics"],
                    "filters": filters,
                    "extras": {
                        "where": "("
                        + params["adhoc_filters"][0]["sqlExpression"]
                        + ")",
                        "having": "("
                        + params["adhoc_filters"][1]["sqlExpression"]
                        + ")",
                    },
                }
            ],
            form_data={"x_axis": "kk_sku"},
        )
    query_object = context.queries[0]
    query_object.validate()
    with patch.object(
        table, "get_sqla_row_level_filters", return_value=[text("shop='A'")]
    ):
        query = table.get_sqla_query(
            columns=[],
            metrics=params["metrics"],
            is_timeseries=False,
            granularity="earliest_ship_date",
            from_dttm=datetime(2026, 1, 10),
            to_dttm=datetime(2026, 1, 13),
            filter=[
                {"col": "earliest_ship_date", "op": "TEMPORAL_RANGE", "val": selected}
            ],
            extras=query_object.extras,
        )
        with database.get_sqla_engine() as engine:
            assert engine.execute(query.sqla_query).fetchall() == expected


@pytest.mark.parametrize(
    "timestamp, expected",
    [(None, "Unknown"), (datetime(2026, 1, 1), "2 days ago")],
)
def test_audit_nullable_timestamps(
    timestamp: datetime | None, expected: str, mocker: MockerFixture
) -> None:
    from flask_babel import force_locale

    from superset.connectors.sqla.models import RowLevelSecurityFilter
    from superset.row_level_security.schemas import RLSListSchema

    mocker.patch("superset.models.helpers.datetime").now.return_value = datetime(
        2026, 1, 3
    )
    rule = RowLevelSecurityFilter(created_on=timestamp, changed_on=timestamp)

    with force_locale("en"):
        assert rule.created_on_delta_humanized() == expected
        assert RLSListSchema(only=("changed_on_delta_humanized",)).dump(rule) == {
            "changed_on_delta_humanized": expected
        }
    assert rule.created_on == rule.changed_on == timestamp

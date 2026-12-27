/*
   Licensed to the Apache Software Foundation (ASF) under one or more
   contributor license agreements.  See the NOTICE file distributed with
   this work for additional information regarding copyright ownership.
   The ASF licenses this file to You under the Apache License, Version 2.0
   (the "License"); you may not use this file except in compliance with
   the License.  You may obtain a copy of the License at

       http://www.apache.org/licenses/LICENSE-2.0

   Unless required by applicable law or agreed to in writing, software
   distributed under the License is distributed on an "AS IS" BASIS,
   WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
   See the License for the specific language governing permissions and
   limitations under the License.
*/
var showControllersOnly = false;
var seriesFilter = "";
var filtersOnlySampleSeries = true;

/*
 * Add header in statistics table to group metrics by category
 * format
 *
 */
function summaryTableHeader(header) {
    var newRow = header.insertRow(-1);
    newRow.className = "tablesorter-no-sort";
    var cell = document.createElement('th');
    cell.setAttribute("data-sorter", false);
    cell.colSpan = 1;
    cell.innerHTML = "Requests";
    newRow.appendChild(cell);

    cell = document.createElement('th');
    cell.setAttribute("data-sorter", false);
    cell.colSpan = 3;
    cell.innerHTML = "Executions";
    newRow.appendChild(cell);

    cell = document.createElement('th');
    cell.setAttribute("data-sorter", false);
    cell.colSpan = 7;
    cell.innerHTML = "Response Times (ms)";
    newRow.appendChild(cell);

    cell = document.createElement('th');
    cell.setAttribute("data-sorter", false);
    cell.colSpan = 1;
    cell.innerHTML = "Throughput";
    newRow.appendChild(cell);

    cell = document.createElement('th');
    cell.setAttribute("data-sorter", false);
    cell.colSpan = 2;
    cell.innerHTML = "Network (KB/sec)";
    newRow.appendChild(cell);
}

/*
 * Populates the table identified by id parameter with the specified data and
 * format
 *
 */
function createTable(table, info, formatter, defaultSorts, seriesIndex, headerCreator) {
    var tableRef = table[0];

    // Create header and populate it with data.titles array
    var header = tableRef.createTHead();

    // Call callback is available
    if(headerCreator) {
        headerCreator(header);
    }

    var newRow = header.insertRow(-1);
    for (var index = 0; index < info.titles.length; index++) {
        var cell = document.createElement('th');
        cell.innerHTML = info.titles[index];
        newRow.appendChild(cell);
    }

    var tBody;

    // Create overall body if defined
    if(info.overall){
        tBody = document.createElement('tbody');
        tBody.className = "tablesorter-no-sort";
        tableRef.appendChild(tBody);
        var newRow = tBody.insertRow(-1);
        var data = info.overall.data;
        for(var index=0;index < data.length; index++){
            var cell = newRow.insertCell(-1);
            cell.innerHTML = formatter ? formatter(index, data[index]): data[index];
        }
    }

    // Create regular body
    tBody = document.createElement('tbody');
    tableRef.appendChild(tBody);

    var regexp;
    if(seriesFilter) {
        regexp = new RegExp(seriesFilter, 'i');
    }
    // Populate body with data.items array
    for(var index=0; index < info.items.length; index++){
        var item = info.items[index];
        if((!regexp || filtersOnlySampleSeries && !info.supportsControllersDiscrimination || regexp.test(item.data[seriesIndex]))
                &&
                (!showControllersOnly || !info.supportsControllersDiscrimination || item.isController)){
            if(item.data.length > 0) {
                var newRow = tBody.insertRow(-1);
                for(var col=0; col < item.data.length; col++){
                    var cell = newRow.insertCell(-1);
                    cell.innerHTML = formatter ? formatter(col, item.data[col]) : item.data[col];
                }
            }
        }
    }

    // Add support of columns sort
    table.tablesorter({sortList : defaultSorts});
}

$(document).ready(function() {

    // Customize table sorter default options
    $.extend( $.tablesorter.defaults, {
        theme: 'blue',
        cssInfoBlock: "tablesorter-no-sort",
        widthFixed: true,
        widgets: ['zebra']
    });

    var data = {"OkPercent": 100.0, "KoPercent": 0.0};
    var dataset = [
        {
            "label" : "FAIL",
            "data" : data.KoPercent,
            "color" : "#FF6347"
        },
        {
            "label" : "PASS",
            "data" : data.OkPercent,
            "color" : "#9ACD32"
        }];
    $.plot($("#flot-requests-summary"), dataset, {
        series : {
            pie : {
                show : true,
                radius : 1,
                label : {
                    show : true,
                    radius : 3 / 4,
                    formatter : function(label, series) {
                        return '<div style="font-size:8pt;text-align:center;padding:2px;color:white;">'
                            + label
                            + '<br/>'
                            + Math.round10(series.percent, -2)
                            + '%</div>';
                    },
                    background : {
                        opacity : 0.5,
                        color : '#000'
                    }
                }
            }
        },
        legend : {
            show : true
        }
    });

    // Creates APDEX table
    createTable($("#apdexTable"), {"supportsControllersDiscrimination": true, "overall": {"data": [0.9797814207650273, 500, 1500, "Total"], "isController": false}, "titles": ["Apdex", "T (Toleration threshold)", "F (Frustration threshold)", "Label"], "items": [{"data": [0.9861111111111112, 500, 1500, "PROD-items"], "isController": false}, {"data": [1.0, 500, 1500, "STUB-oss"], "isController": false}, {"data": [1.0, 500, 1500, "PROFILE-health"], "isController": false}, {"data": [1.0, 500, 1500, "GATEWAY-health"], "isController": false}, {"data": [0.8482758620689655, 500, 1500, "CRED-merchants"], "isController": false}, {"data": [1.0, 500, 1500, "DELIVERY-health"], "isController": false}, {"data": [1.0, 500, 1500, "TRADE-health"], "isController": false}, {"data": [1.0, 500, 1500, "STUB-pay"], "isController": false}, {"data": [0.9640287769784173, 500, 1500, "MYSQL-select-1"], "isController": false}, {"data": [0.9862068965517241, 500, 1500, "ACC-captcha"], "isController": false}, {"data": [1.0, 500, 1500, "STUB-realname"], "isController": false}, {"data": [0.9568345323741008, 500, 1500, "REDIS-ping"], "isController": false}, {"data": [1.0, 500, 1500, "STUB-llm"], "isController": false}]}, function(index, item){
        switch(index){
            case 0:
                item = item.toFixed(3);
                break;
            case 1:
            case 2:
                item = formatDuration(item);
                break;
        }
        return item;
    }, [[0, 0]], 3);

    // Create statistics table
    createTable($("#statisticsTable"), {"supportsControllersDiscrimination": true, "overall": {"data": ["Total", 1830, 0, 0.0, 104.38907103825133, 0, 9019, 14.0, 211.0, 402.0, 976.5800000000045, 20.627155706846413, 5.094849780343335, 3.9111043031008363], "isController": false}, "titles": ["Label", "#Samples", "FAIL", "Error %", "Average", "Min", "Max", "Median", "90th pct", "95th pct", "99th pct", "Transactions/s", "Received", "Sent"], "items": [{"data": ["PROD-items", 144, 0, 0.0, 179.38888888888889, 26, 1099, 121.5, 309.0, 376.75, 1063.450000000001, 1.6583556942637017, 0.5031884119516774, 0.37896018794697867], "isController": false}, {"data": ["STUB-oss", 139, 0, 0.0, 18.827338129496415, 1, 110, 12.0, 43.0, 95.0, 107.99999999999997, 1.6583352223242942, 0.40648646562831814, 0.4016280616566649], "isController": false}, {"data": ["PROFILE-health", 139, 0, 0.0, 7.9136690647481975, 3, 45, 6.0, 13.0, 17.0, 43.79999999999998, 1.6554319605554628, 0.48938614290307986, 0.3427261480837482], "isController": false}, {"data": ["GATEWAY-health", 139, 0, 0.0, 9.40287769784173, 3, 96, 6.0, 18.0, 23.0, 77.99999999999974, 1.6562012224909743, 0.22643376088743788, 0.3574418654008841], "isController": false}, {"data": ["CRED-merchants", 145, 0, 0.0, 414.76551724137926, 128, 1324, 400.0, 618.6, 806.9999999999999, 1274.3199999999993, 1.6530244647620786, 0.9311065538144964, 0.3841990455208737], "isController": false}, {"data": ["DELIVERY-health", 140, 0, 0.0, 9.650000000000002, 0, 97, 6.0, 14.900000000000006, 41.89999999999975, 94.95000000000002, 1.6202766043631733, 0.48044320713500377, 0.33544789074706327], "isController": false}, {"data": ["TRADE-health", 144, 0, 0.0, 8.083333333333327, 3, 77, 6.0, 13.0, 18.5, 66.65000000000026, 1.6627215518734484, 0.4882756119739045, 0.34423532128629986], "isController": false}, {"data": ["STUB-pay", 139, 0, 0.0, 21.057553956834532, 2, 105, 14.0, 41.0, 96.0, 104.6, 1.658552882779687, 0.40492013739738447, 0.40492013739738447], "isController": false}, {"data": ["MYSQL-select-1", 139, 0, 0.0, 144.7553956834532, 7, 3805, 14.0, 106.0, 196.0, 3770.9999999999995, 1.6566157366576884, 0.008088944026648868, 0.0], "isController": false}, {"data": ["ACC-captcha", 145, 0, 0.0, 66.59310344827587, 13, 729, 22.0, 120.0, 206.79999999999995, 728.54, 1.6417572463768115, 0.5859375, 0.34791144771852356], "isController": false}, {"data": ["STUB-realname", 139, 0, 0.0, 20.31654676258992, 1, 104, 12.0, 51.0, 98.0, 102.79999999999998, 1.656556507645187, 0.3559008121893956, 0.3591362741183901], "isController": false}, {"data": ["REDIS-ping", 139, 0, 0.0, 430.021582733813, 11, 9019, 21.0, 117.0, 308.0, 9018.6, 1.730513053546307, 0.008449770769269076, 0.0], "isController": false}, {"data": ["STUB-llm", 139, 0, 0.0, 15.964028776978406, 1, 103, 13.0, 25.0, 37.0, 102.19999999999999, 1.658651838239681, 0.37902786147273965, 0.40980362800257747], "isController": false}]}, function(index, item){
        switch(index){
            // Errors pct
            case 3:
                item = item.toFixed(2) + '%';
                break;
            // Mean
            case 4:
            // Mean
            case 7:
            // Median
            case 8:
            // Percentile 1
            case 9:
            // Percentile 2
            case 10:
            // Percentile 3
            case 11:
            // Throughput
            case 12:
            // Kbytes/s
            case 13:
            // Sent Kbytes/s
                item = item.toFixed(2);
                break;
        }
        return item;
    }, [[0, 0]], 0, summaryTableHeader);

    // Create error table
    createTable($("#errorsTable"), {"supportsControllersDiscrimination": false, "titles": ["Type of error", "Number of errors", "% in errors", "% in all samples"], "items": []}, function(index, item){
        switch(index){
            case 2:
            case 3:
                item = item.toFixed(2) + '%';
                break;
        }
        return item;
    }, [[1, 1]]);

        // Create top5 errors by sampler
    createTable($("#top5ErrorsBySamplerTable"), {"supportsControllersDiscrimination": false, "overall": {"data": ["Total", 1830, 0, "", "", "", "", "", "", "", "", "", ""], "isController": false}, "titles": ["Sample", "#Samples", "#Errors", "Error", "#Errors", "Error", "#Errors", "Error", "#Errors", "Error", "#Errors", "Error", "#Errors"], "items": [{"data": [], "isController": false}, {"data": [], "isController": false}, {"data": [], "isController": false}, {"data": [], "isController": false}, {"data": [], "isController": false}, {"data": [], "isController": false}, {"data": [], "isController": false}, {"data": [], "isController": false}, {"data": [], "isController": false}, {"data": [], "isController": false}, {"data": [], "isController": false}, {"data": [], "isController": false}, {"data": [], "isController": false}]}, function(index, item){
        return item;
    }, [[0, 0]], 0);

});

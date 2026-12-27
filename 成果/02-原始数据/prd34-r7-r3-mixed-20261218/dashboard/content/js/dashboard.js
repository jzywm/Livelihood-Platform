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
    createTable($("#apdexTable"), {"supportsControllersDiscrimination": true, "overall": {"data": [0.9873693379790941, 500, 1500, "Total"], "isController": false}, "titles": ["Apdex", "T (Toleration threshold)", "F (Frustration threshold)", "Label"], "items": [{"data": [0.9944029850746269, 500, 1500, "PROD-items"], "isController": false}, {"data": [1.0, 500, 1500, "STUB-oss"], "isController": false}, {"data": [1.0, 500, 1500, "PROFILE-health"], "isController": false}, {"data": [1.0, 500, 1500, "GATEWAY-health"], "isController": false}, {"data": [0.8903345724907064, 500, 1500, "CRED-merchants"], "isController": false}, {"data": [1.0, 500, 1500, "DELIVERY-health"], "isController": false}, {"data": [1.0, 500, 1500, "TRADE-health"], "isController": false}, {"data": [1.0, 500, 1500, "STUB-pay"], "isController": false}, {"data": [0.9846743295019157, 500, 1500, "MYSQL-select-1"], "isController": false}, {"data": [0.9981412639405205, 500, 1500, "ACC-captcha"], "isController": false}, {"data": [1.0, 500, 1500, "STUB-realname"], "isController": false}, {"data": [0.9693486590038314, 500, 1500, "REDIS-ping"], "isController": false}, {"data": [1.0, 500, 1500, "STUB-llm"], "isController": false}]}, function(index, item){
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
    createTable($("#statisticsTable"), {"supportsControllersDiscrimination": true, "overall": {"data": ["Total", 3444, 0, 0.0, 83.99506387921005, 0, 9422, 13.0, 212.0, 313.0, 711.1000000000004, 28.771689459570098, 7.0900619042447435, 5.45769870082539], "isController": false}, "titles": ["Label", "#Samples", "FAIL", "Error %", "Average", "Min", "Max", "Median", "90th pct", "95th pct", "99th pct", "Transactions/s", "Received", "Sent"], "items": [{"data": ["PROD-items", 268, 0, 0.0, 174.12313432835816, 23, 601, 122.0, 313.0, 395.69999999999976, 503.62, 2.273209211586581, 0.6895784516943043, 0.5194638237414648], "isController": false}, {"data": ["STUB-oss", 262, 0, 0.0, 15.698473282442734, 1, 107, 12.0, 18.0, 38.69999999999999, 99.37, 2.252794496990542, 0.5521986511177988, 0.5455986672398968], "isController": false}, {"data": ["PROFILE-health", 265, 0, 0.0, 6.973584905660381, 0, 48, 5.0, 10.0, 13.0, 41.019999999999925, 2.2628104960251387, 0.669011730857904, 0.46847248550520443], "isController": false}, {"data": ["GATEWAY-health", 265, 0, 0.0, 6.362264150943399, 3, 49, 5.0, 10.0, 17.0, 35.75999999999965, 2.26296508202181, 0.3093897573076693, 0.48839383117853513], "isController": false}, {"data": ["CRED-merchants", 269, 0, 0.0, 376.75464684014923, 108, 1409, 312.0, 694.0, 907.5, 1267.000000000002, 2.262196096240045, 1.273906075236942, 0.5257838583057918], "isController": false}, {"data": ["DELIVERY-health", 265, 0, 0.0, 8.920754716981136, 3, 104, 5.0, 13.400000000000006, 40.0, 63.299999999998875, 2.2628298181197164, 0.6709770728375032, 0.46847648578259754], "isController": false}, {"data": ["TRADE-health", 268, 0, 0.0, 8.332089552238804, 2, 101, 6.0, 11.0, 19.0, 98.24000000000001, 2.2748686433124803, 0.6682393482246688, 0.47096889881078696], "isController": false}, {"data": ["STUB-pay", 264, 0, 0.0, 18.11363636363636, 1, 203, 12.0, 26.0, 78.75, 108.05000000000007, 2.263937364399585, 0.5527190831053674, 0.5527190831053674], "isController": false}, {"data": ["MYSQL-select-1", 261, 0, 0.0, 69.54022988505756, 7, 3435, 14.0, 97.0, 115.79999999999995, 2977.6799999999967, 2.2704339051463167, 0.01108610305247225, 0.0], "isController": false}, {"data": ["ACC-captcha", 269, 0, 0.0, 54.628252788104106, 10, 599, 20.0, 119.0, 205.0, 348.50000000000244, 2.2641191818870463, 0.807889500568134, 0.47979869381786044], "isController": false}, {"data": ["STUB-realname", 264, 0, 0.0, 16.07954545454546, 1, 104, 12.0, 28.5, 44.0, 93.40000000000009, 2.2639179501252014, 0.4863886220972113, 0.4908103368435496], "isController": false}, {"data": ["REDIS-ping", 261, 0, 0.0, 315.73563218390797, 0, 9422, 21.0, 120.80000000000001, 211.89999999999998, 9420.38, 2.336595017054458, 0.01140915535671122, 0.0], "isController": false}, {"data": ["STUB-llm", 263, 0, 0.0, 18.03802281368822, 1, 408, 13.0, 22.0, 39.0, 143.3200000000012, 2.257510729613734, 0.5158764753218884, 0.5577638814377682], "isController": false}]}, function(index, item){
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
    createTable($("#top5ErrorsBySamplerTable"), {"supportsControllersDiscrimination": false, "overall": {"data": ["Total", 3444, 0, "", "", "", "", "", "", "", "", "", ""], "isController": false}, "titles": ["Sample", "#Samples", "#Errors", "Error", "#Errors", "Error", "#Errors", "Error", "#Errors", "Error", "#Errors", "Error", "#Errors"], "items": [{"data": [], "isController": false}, {"data": [], "isController": false}, {"data": [], "isController": false}, {"data": [], "isController": false}, {"data": [], "isController": false}, {"data": [], "isController": false}, {"data": [], "isController": false}, {"data": [], "isController": false}, {"data": [], "isController": false}, {"data": [], "isController": false}, {"data": [], "isController": false}, {"data": [], "isController": false}, {"data": [], "isController": false}]}, function(index, item){
        return item;
    }, [[0, 0]], 0);

});
